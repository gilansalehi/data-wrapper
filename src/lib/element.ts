// `<data-wrapper>`: the custom element and its loader.
//
// Loading a view (`load`) is the platform's module system, used as-is:
//
// 1. The view HTML is fetched (same-origin only: a view is trusted code).
// 2. Its one `<script type="module" data-module="@name">` is imported under
//    that name. ES modules are keyed by URL, so an inline script becomes a
//    Blob URL, and an injected import map binds `@name` to it — which is what
//    lets other modules `import … from '@name'` to share its state.
// 3. Browsers that refuse import maps added after the first module load
//    throw a resolution error; then es-module-shims (`data-shim-src`) does the
//    import instead.
// 4. The default export, if any, is the factory → per-wrapper instance.
// 5. The content swaps in, a ComponentRuntime is created, and `wake` binds it.
//
// Module records and import maps are permanent: ES modules cannot be unloaded.
import {
    resolve,
    rootContext,
    unwake,
    wake,
    type BindingContext,
    type Wrapper,
    type WrapperLoader,
} from './engine.ts';
import {
    ComponentRuntime,
    type CapturedSlots,
    type ComponentContext,
    type ComponentFactory,
    type ComponentInstance,
    type ComponentModule,
    type ComponentProps,
} from './component.ts';
import { pURL, type Off } from './utils.ts';

type ComponentModuleRecord = {
    viewURL: string;
    module:  Promise<ComponentModule>;
};

type ImportShim = (specifier: string) => Promise<ComponentModule>;
type ShimGlobal = typeof globalThis & { importShim?: ImportShim };

const componentModules = new Map<string, ComponentModuleRecord>();
const loadVersions = new WeakMap<Wrapper, number>();
const nextLoadVersion = (wrapper: Wrapper): number => {
    const version = (loadVersions.get(wrapper) ?? 0) + 1;
    loadVersions.set(wrapper, version);
    return version;
};
let shimPromise: Promise<ImportShim> | undefined;
const viewSourceOrigin = document.location.origin;
const isTrustedViewSource = (url: URL): boolean =>
    url.origin === viewSourceOrigin;

const canonicalViewURL = (url: URL) => {
    const canonical = new URL(url);
    canonical.search = '';
    canonical.hash = '';
    return canonical.href;
};

const shimConfig = () =>
    document.querySelector<HTMLScriptElement>('script[data-shim-src]');

const shimSource = () =>
    shimConfig()?.dataset.shimSrc;

export const loadShim = (): Promise<ImportShim> => {
    const global = globalThis as ShimGlobal;
    if (global.importShim) return Promise.resolve(global.importShim);
    if (shimPromise) return shimPromise;

    const config = shimConfig();
    const src = config?.dataset.shimSrc;
    if (!src) return Promise.reject(new Error('No data-shim-src configured'));

    shimPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.async = true;
        const integrity = config.dataset.shimIntegrity?.trim();
        if (integrity) {
            script.integrity = integrity;
            script.crossOrigin = 'anonymous';
        }
        script.onload = () => global.importShim
            ? resolve(global.importShim)
            : reject(new Error(`Module shim ${src} did not expose importShim()`));
        script.onerror = () => reject(new Error(`Failed to load module shim ${src}`));
        document.head.append(script);
    });
    return shimPromise;
};

const isResolutionError = (error: unknown): error is TypeError =>
    error instanceof TypeError
    && /bare specifier|resolve(?: module)? specifier|does not resolve to a valid URL/i.test(error.message);

const importMappedModule = async (name: string): Promise<ComponentModule> => {
    const global = globalThis as ShimGlobal;
    if (global.importShim) return global.importShim(name);

    try {
        return await import(name) as ComponentModule;
    } catch (error) {
        if (!isResolutionError(error)) throw error;
        if (shimSource()) return (await loadShim())(name);
        throw new Error(
            `Could not resolve component module "${name}". Add es-module-shims with data-shim-src.`,
            { cause: error },
        );
    }
};

const importComponent = (
    script: HTMLScriptElement,
    viewURL: URL,
): Promise<ComponentModule> => {
    const name = script.dataset.module?.trim();
    const owner = canonicalViewURL(viewURL);
    if (!name) {
        throw new Error(`Component module ${viewURL.href} requires a data-module name`);
    }

    const existing = componentModules.get(name);
    if (existing) {
        if (existing.viewURL !== owner) {
            throw new Error(
                `Duplicate data-module "${name}" in ${viewURL.href}; ` +
                `already registered by ${existing.viewURL}`
            );
        }
        return existing.module;
    }

    const srcAttr = script.getAttribute('src');
    const moduleURL = srcAttr
        ? new URL(srcAttr, viewURL.href).href
        : URL.createObjectURL(new Blob([
            `${script.textContent ?? ''}\n//# sourceURL=${name}\n`,
        ], { type: 'text/javascript' }));

    const importMap = document.createElement('script');
    importMap.type = 'importmap';
    importMap.textContent = JSON.stringify({ imports: { [name]: moduleURL } });
    document.head.append(importMap);

    const module = importMappedModule(name);
    componentModules.set(name, { viewURL: owner, module });
    return module;
};

const OMIT_INPUT = Symbol('omit-input');

const parseInputLiteral = (value: string): unknown => {
    try { return JSON.parse(value); }
    catch { return value; }
};

// One `src` query entry → one prop. `?customer` is shorthand for
// `?customer=customer`. A value that resolves in the parent's context becomes
// a reader function (props stay live); otherwise it is a literal, no warning:
// written values are JSON-parsed (`?start=5` → 5), the bare shorthand stays a
// string. Reserved protocols and missing `//id/…` inputs are omitted.
const inputProp = (name: string, value: string, ctx?: BindingContext): unknown => {
    const expr    = value === '' ? name : value;
    const address = pURL(expr);
    if (ctx) {
        if (address.scope === 'reserved') return OMIT_INPUT;
        const source = resolve(ctx, address);
        if (source) return () => source.read();
    }
    if (address.scope === 'wrapper') {
        console.warn(`data-wrapper: unresolved cross-wrapper input "${expr}"`);
        return OMIT_INPUT;
    }
    return value === '' ? expr : parseInputLiteral(value);
};

const inputProps = (
    src: string,
    url: URL,
    ctx?: BindingContext,
): ComponentProps => {
    const props: Record<string, unknown> = Object.create(null);
    const seen = new Set<string>();
    for (const [name, value] of url.searchParams) {
        if (seen.has(name)) continue;   // first entry wins
        seen.add(name);
        const prop = inputProp(name, value, ctx);
        if (prop !== OMIT_INPUT) props[name] = prop;
    }
    props.url = src;
    return Object.freeze(props) as ComponentProps;
};

// Slots are the wrapper's authored children, captured before the view
// replaces them: grouped by `slot` name ('' for unnamed), comments and
// whitespace-only text dropped.
const isCapturableSlotNode = (node: ChildNode): boolean =>
    node.nodeType !== Node.COMMENT_NODE
    && (node.nodeType !== Node.TEXT_NODE || !!node.textContent?.trim());

const captureSlots = (wrapper: Element): CapturedSlots => {
    const slots: Record<string, ChildNode[]> = Object.create(null);
    for (const node of [...wrapper.childNodes]) {
        if (!isCapturableSlotNode(node)) continue;
        const key = node instanceof Element ? node.getAttribute('slot') ?? '' : '';
        (slots[key] ??= []).push(node);
    }
    for (const key of Object.keys(slots)) Object.freeze(slots[key]);
    return Object.freeze(slots);
};

const isNestedWrapper = (wrapper: HTMLElement): boolean =>
    !!wrapper.parentElement?.closest('data-wrapper');

export class DataWrapper extends HTMLElement {
    declare _unsubs:     Off[];
    declare _component?: ComponentRuntime;
    declare _loadedSrc?: string;
    private _disconnectQueued = false;

    constructor() {
        super();
        this._unsubs    = [];
    }

    connectedCallback() {
        const src = this.getAttribute('src');
        if (src) {
            if (isNestedWrapper(this)) return;
            // Already loaded this src — e.g. a DOM move (disconnect + reconnect):
            // keep the live component, don't reload. disconnectedCallback defers
            // teardown and skips it on reconnect, so the instance survives moves;
            // tearing down eagerly here would break that move-safety.
            if (this._loadedSrc === src) return;
            // Load errors throw by default (ticket 005): surface as an uncaught
            // rejection with src attribution rather than swallowing to the console.
            Promise.resolve(load(this, src)).catch((err: unknown) => {
                throw new Error(`<data-wrapper src="${src}"> failed to load`, { cause: err });
            });
        }
        else wake(this, rootContext(this), load);
    }

    disconnectedCallback() {
        if (this._disconnectQueued) return;
        this._disconnectQueued = true;
        queueMicrotask(() => {
            this._disconnectQueued = false;
            if (this.isConnected) return;
            nextLoadVersion(this);
            // unwake before destroy so factory cleanups (registered via ctx.cleanup)
            // run while the component runtime is still live — an action can flush
            // state during teardown.
            unwake(this);
            this._component?.destroy();
            this._component = undefined;
            this._loadedSrc = undefined;
        });
    }
}

export const load: WrapperLoader = async (wrapper: Wrapper, src: string, ctx?: BindingContext) => {
    const version = nextLoadVersion(wrapper);
    if (wrapper._loadedSrc === src) return;
    const isCurrent = () => loadVersions.get(wrapper) === version;

    const url  = new URL(src, document.baseURI);
    if (!isTrustedViewSource(url)) {
        console.error(`data-wrapper: blocked cross-origin src "${src}"`);
        return;
    }

    const props = inputProps(src, url, ctx);
    const res  = await fetch(url);
    if (!isCurrent()) return;
    if (!res.ok) {
        throw new Error(`Component view ${url.href} failed to load: ${res.status} ${res.statusText}`.trim());
    }
    const html = await res.text();
    if (!isCurrent()) return;
    const tpl  = document.createElement('template');
    tpl.innerHTML = html;

    const scripts = tpl.content.querySelectorAll<HTMLScriptElement>(
        'script[type="module"][data-module]'
    );
    if (scripts.length > 1) {
        throw new Error(`Component view ${url.href} may contain only one data-module script`);
    }
    const script = scripts[0];
    const slots = captureSlots(wrapper);

    let componentModule: ComponentModule | undefined;
    let instance: ComponentInstance | undefined;
    const factoryUnsubs: Off[] = [];
    if (script) {
        script.remove();
        componentModule = await importComponent(script, url);
        if (!isCurrent()) return;
        const factory = componentModule.default;
        if (factory !== undefined) {
            if (typeof factory !== 'function') {
                throw new Error(`Component module ${url.href} default export must be a factory function`);
            }
            try {
                const context: ComponentContext = Object.freeze({
                    wrapper,
                    url,
                    params: url.searchParams,
                    props,
                    slots,
                    cleanup: off => factoryUnsubs.push(off),
                });
                const created = (factory as ComponentFactory)(context);
                if (created != null && typeof created !== 'object') {
                    throw new Error(`Component module ${url.href} factory must return an object or nothing`);
                }
                instance = created as ComponentInstance | undefined;
            } catch (error) {
                for (const off of factoryUnsubs.splice(0)) off();
                throw error;
            }
        }
    }

    unwake(wrapper);
    wrapper._component?.destroy();
    wrapper.innerHTML = '';
    wrapper.append(tpl.content);
    wrapper._unsubs    = factoryUnsubs;
    wrapper._component = componentModule
        ? new ComponentRuntime(componentModule, instance)
        : undefined;
    // Commit _loadedSrc only after a successful wake() so a wake-time failure
    // leaves the wrapper retryable rather than marked-loaded (ticket 005).
    wake(wrapper, rootContext(wrapper), load);
    wrapper._loadedSrc = src;
};

if (typeof customElements !== 'undefined' && !customElements.get('data-wrapper')) {
    customElements.define('data-wrapper', DataWrapper);
}
