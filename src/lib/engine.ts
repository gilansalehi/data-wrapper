import { p, on, readPath, cloneTemplate, type Off, type pURL } from './utils.ts';
import { action } from './component.ts';

// --- types -------------------------------------------------------------------

export type Sub      = (value: unknown) => void;
export type Subs     = Sub[];
export type Station  = Record<string, Subs>;
export type Item     = Record<string, unknown>;
export type Row      = { node: Element; item: Item; subs: Station; unsubs: Off[] };
export type ListCache = Map<Element, Map<unknown, Row>>;
export type CapturedSlots = Readonly<Record<string, readonly ChildNode[]>>;

export type BindingContext = {
    wrapper: Wrapper;
    scope:   SourceScope | null;
    parent:  BindingContext | null;
    unsubs:  Off[];
};

// `read` is the bound value: a function export is called to compute it. `ref`
// is the binding itself, uncalled — what `@` needs to find an action.
export type Source = {
    read:      ()        => unknown;
    ref:       ()        => unknown;
    subscribe: (cb: Sub) => Off;
};

export type SourceScope = {
    source: (path: string) => Source | null;
    item?:  () => Item | undefined;
};

export type ComponentBindingRuntime = SourceScope & {
    destroy: () => void;
};

export type Wrapper = HTMLElement & {
    _unsubs:     Off[];
    _listCache:  ListCache;
    _component?: ComponentBindingRuntime;
    _loadedSrc?: string;
};

export type DispatchDetail = {
    originalEvent: Event;
    path:          string;
    item?:         Item;
};

export interface DirectiveContext extends pURL {
    ctx:     BindingContext;
    el:      Element;
    wake:    (node: Element, ctx: BindingContext) => void;
    cleanup: (off: Off) => void;
}
export type DirectiveUpdater = Sub;
export type DirectiveHandler = (ctx: DirectiveContext) => DirectiveUpdater;
export type Formatter        = (value: unknown, arg?: unknown) => unknown;
export type WrapperLoader    = (wrapper: Wrapper, src: string, ctx?: BindingContext) => void | Promise<void>;

export const rootContext = (wrapper: Wrapper): BindingContext =>
    ({ wrapper, scope: wrapper._component ?? null, parent: null, unsubs: wrapper._unsubs });

const childContext = (parent: BindingContext, row: Row): BindingContext =>
    ({ wrapper: parent.wrapper, scope: rowScope(row), parent, unsubs: row.unsubs });

const blockContext = (parent: BindingContext, unsubs: Off[]): BindingContext =>
    ({ wrapper: parent.wrapper, scope: null, parent, unsubs });

// The row scope `depth` rows up: 0 is the nearest row (`./`), 1 its parent (`../`).
const rowScopeAt = (ctx: BindingContext, depth: number): SourceScope | null => {
    for (let c: BindingContext | null = ctx; c; c = c.parent) {
        if (!c.scope?.item) continue;
        if (depth === 0) return c.scope;
        depth -= 1;
    }
    return null;
};

const rootScope = (ctx: BindingContext): SourceScope | null => {
    let root = ctx;
    while (root.parent) root = root.parent;
    return root.scope;
};

export const nearestItem = (ctx: BindingContext): Item | undefined =>
    rowScopeAt(ctx, 0)?.item?.();

const ownerUnsubs = (ctx: BindingContext): Off[] =>
    ctx.unsubs;

const own = (ctx: BindingContext, off: Off) => {
    ownerUnsubs(ctx).push(off);
};

// --- station primitives ------------------------------------------------------
export const subscribe = (st: Station, ch: string, sub: Sub, value: unknown): Off => {
    const subs = (st[ch] ??= []);
    subs.push(sub);
    sub(value);
    return () => { const i = subs.indexOf(sub); if (i !== -1) subs.splice(i, 1); };
};

export const publish = (st: Station, ch: string, value: unknown) => {
    for (const sub of [...(st[ch] ?? [])]) sub(value);
};

export const unwire = (offs: Off[]) => { for (const off of offs) off(); offs.length = 0; };

export const unwake = (wrapper: Wrapper) => {
    for (const cache of wrapper._listCache.values())
        for (const row of cache.values()) unwire(row.unsubs);
    unwire(wrapper._unsubs);
    for (const el of wakeNodes(wrapper)) el.removeAttribute(LIVE);
};

const isCapturableSlotNode = (node: ChildNode): boolean =>
    node.nodeType !== Node.COMMENT_NODE
    && (node.nodeType !== Node.TEXT_NODE || !!node.textContent?.trim());

export const captureSlots = (wrapper: Element): CapturedSlots => {
    const slots: Record<string, ChildNode[]> = Object.create(null);
    for (const node of [...wrapper.childNodes]) {
        if (!isCapturableSlotNode(node)) continue;
        const key = node instanceof Element ? node.getAttribute('slot') ?? '' : '';
        (slots[key] ??= []).push(node);
    }
    for (const key of Object.keys(slots)) Object.freeze(slots[key]);
    return Object.freeze(slots);
};

// --- registries --------------------------------------------------------------

export const DW_DIRECTIVES = new Map<string, DirectiveHandler>();

const text = (value: unknown): string =>
    value == null ? '' : String(value);

const numberValue = (value: unknown): number | null => {
    if (value == null || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
};

const dateValue = (value: unknown): Date | null => {
    if (value == null || value === '') return null;
    const date = value instanceof Date ? value : new Date(value as string | number);
    return Number.isNaN(date.getTime()) ? null : date;
};

const fixedDigits = (arg: unknown, fallback = 2): number => {
    const n = Number.parseInt(String(arg ?? ''), 10);
    return Number.isFinite(n) ? Math.max(0, Math.min(20, n)) : fallback;
};

const boolLabel = (value: unknown, arg: unknown, yes: string, no: string): string => {
    const labels = arg == null || arg === '' ? [yes, no] : String(arg).split(':');
    return value ? labels[0] : (labels[1] ?? '');
};

const caseText = (value: unknown, arg: unknown): string => {
    const s = text(value);
    switch (String(arg ?? '').toLowerCase()) {
        case 'upper':    return s.toUpperCase();
        case 'lower':    return s.toLowerCase();
        case 'title':    return s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
        case 'sentence': return s ? s[0].toUpperCase() + s.slice(1) : s;
        default:         return s;
    }
};

const truncateText = (value: unknown, arg: unknown): string => {
    const s = text(value);
    const n = Number.parseInt(String(arg ?? ''), 10);
    if (!Number.isFinite(n) || n <= 0 || s.length <= n) return s;
    return n <= 3 ? s.slice(0, n) : `${s.slice(0, n - 3)}...`;
};

const countValue = (value: unknown, arg: unknown): number => {
    if (value == null) return 0;
    if (arg === 'words') return text(value).trim().split(/\s+/).filter(Boolean).length;
    if (arg === 'chars') return text(value).length;
    return typeof (value as { length?: unknown }).length === 'number'
        ? (value as { length: number }).length
        : 0;
};

const sortValue = (value: unknown, arg: unknown): unknown => {
    if (!Array.isArray(value)) return value;
    let key = String(arg ?? '').trim();
    let desc = false;
    if (key.startsWith('-')) { desc = true; key = key.slice(1); }
    const colon = key.indexOf(':');
    if (colon !== -1) {
        desc = key.slice(colon + 1).toLowerCase() === 'desc';
        key = key.slice(0, colon);
    }
    const read = (item: unknown) => key ? readPath(item, key) : item;
    return [...value].sort((a, b) => {
        const av = read(a);
        const bv = read(b);
        if (av == null && bv == null) return 0;
        if (av == null) return 1;
        if (bv == null) return -1;
        const order = typeof av === 'number' && typeof bv === 'number'
            ? av - bv
            : String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' });
        return desc ? -order : order;
    });
};

const uniqueValue = (value: unknown, arg: unknown): unknown => {
    if (!Array.isArray(value)) return value;
    const key = String(arg ?? '');
    const seen = new Set<unknown>();
    return value.filter(item => {
        const id = key ? readPath(item, key) : item;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
    });
};

export const DW_FORMATTERS = new Map<string, Formatter>([
    ['bool',     (v, arg) => boolLabel(v, arg, 'true', 'false')],
    ['default',  (v, arg) => v == null || v === '' ? text(arg) : v],
    ['case',     caseText],
    ['trim',     v => text(v).trim()],
    ['truncate', truncateText],
    ['count',    countValue],
    ['join',     (v, arg) => Array.isArray(v) ? v.join(arg === '' || arg == null ? ', ' : String(arg)) : text(v)],
    ['sort',     sortValue],
    ['unique',   uniqueValue],
    ['number',   v => { const n = numberValue(v); return n == null ? '' : new Intl.NumberFormat('en-US').format(n); }],
    ['fixed',    (v, arg) => { const n = numberValue(v); return n == null ? '' : n.toFixed(fixedDigits(arg)); }],
    ['percent',  (v, arg) => {
        const n = numberValue(v);
        return n == null ? '' : new Intl.NumberFormat('en-US', {
            style: 'percent',
            maximumFractionDigits: fixedDigits(arg, 0),
        }).format(n);
    }],
    ['currency', (v, arg) => {
        const n = numberValue(v);
        if (n == null) return '';
        try {
            return new Intl.NumberFormat('en-US', {
                style: 'currency',
                currency: String(arg || 'USD').toUpperCase(),
            }).format(n);
        } catch {
            return '';
        }
    }],
    ['date',     v => dateValue(v)?.toLocaleDateString('en-US') ?? ''],
    ['time',     v => dateValue(v)?.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) ?? ''],
    ['datetime', v => dateValue(v)?.toLocaleString('en-US') ?? ''],
    ['json',     v => { try { return JSON.stringify(v) ?? ''; } catch { return text(v); } }],
]);

export const PROP_ALIASES: Record<string, string> = {
    text:       'textContent',
    class:      'className',
    // `$unsafeHTML` is the opt-in for raw HTML — `unsafe` is in the name, so the
    // dev has said the word. The bare `$innerhtml`/`$outerhtml` forms throw (see
    // `bind`). Both casings alias because the DOM lowercases attribute names, so
    // an authored `$unsafeHTML` reaches us as `unsafehtml`.
    unsafeHTML: 'innerHTML',
    unsafehtml: 'innerHTML',
};

// --- bind --------------------------------------------------------------------

// URL-bearing attributes where a `javascript:`/`vbscript:` value is code
// execution. Bindings carry runtime values from data, so we neutralize the value
// at write time rather than trusting the author.
const URL_ATTRS = new Set([
    'href',
    'src',
    'action',
    'formaction',
    'data',
    'ping',
    'poster',
    'background',
]);
// A browser's URL parser ignores ASCII whitespace and C0 control characters, so
// `java\tscript:` still resolves to the javascript: scheme. Strip those from a
// copy before reading the scheme; the original value is what we store or drop.
const CONTROL_CHARS = /[\u0000-\u0020]+/g;
// Bound URL values pass an allowlist, not a blocklist: a value with a scheme
// is written only if that scheme is affirmatively allowed for the attribute.
// Schemeless values (relative paths, //host, ?query, #fragment) always pass.
// `href` adds the link schemes; `src`/`poster` add the media-embedding ones —
// which means a data: iframe src slips through the attr-name check (opaque
// origin, so no parent access; accepted and documented). Anything else can be
// authored statically — the guard covers bound values only.
const URL_SCHEME = /^[a-z][a-z0-9+.-]*(?=:)/i;
const URL_SCHEMES_COMMON = new Set(['http', 'https']);
const URL_SCHEMES_EXTRA: Record<string, ReadonlySet<string>> = {
    href:   new Set(['mailto', 'tel']),
    src:    new Set(['data', 'blob']),
    poster: new Set(['data', 'blob']),
};

const isAllowedUrl = (prop: string, val: unknown): boolean => {
    const scheme = String(val).replace(CONTROL_CHARS, '').match(URL_SCHEME)?.[0].toLowerCase();
    if (!scheme) return true;
    return URL_SCHEMES_COMMON.has(scheme) || (URL_SCHEMES_EXTRA[prop]?.has(scheme) ?? false);
};

const setProp = (el: Element, prop: string, val: unknown) => {
    const urlProp = prop.toLowerCase();
    if (URL_ATTRS.has(urlProp) && !isAllowedUrl(urlProp, val)) {
        console.warn(`data-wrapper: blocked disallowed URL scheme in ${prop}="${String(val)}"`);
        return;
    }
    const value = prop === 'textContent' ? String(val ?? '') : val;
    if (prop in el) (el as unknown as Record<string, unknown>)[prop] = value;
    else el.setAttribute(prop, String(val));
};

export const bind = (el: Element, prop: string): Sub => {
    const lower = prop.toLowerCase();
    // Raw-HTML sinks with a safe twin (`$text`) throw so they can't be reached by
    // accident; raw HTML needs the explicit `$unsafeHTML` opt-in. `srcdoc` is the
    // one HTML sink we let through — it has no safe alternative and naming it is
    // itself the opt-in (documented on the security info page).
    if (lower === 'innerhtml' || lower === 'outerhtml') {
        throw new Error(
            `$${prop} is blocked: binding raw HTML is an XSS risk. Use $text for ` +
            `safe text, or $unsafeHTML to opt into raw HTML when you trust the value.`
        );
    }
    // Event handlers are the `@event` interface, never a `$` binding. Blocking
    // `$on*` closes the event-handler sink class and points to the one right way.
    if (lower.length > 2 && lower.startsWith('on')) {
        throw new Error(
            `$${prop} is blocked: bind events with @${lower.slice(2)} (the @event ` +
            `interface), not a $ property binding.`
        );
    }
    if (prop === 'class') {
        const base = el.className;
        return v => { if (v == null) return;
            setProp(el, 'className', (base + ' ' + String(v)).replace(/\s+/g, ' ').trim());
        };
    }
    const alias = PROP_ALIASES[prop] || prop;
    return v => setProp(el, alias, v);
};

// --- wire / wake -------------------------------------------------------------

const TOKENS    = '@$*';
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const LIVE      = '_live';

const formatter = (params: URLSearchParams) => {
    const steps: ((v: unknown) => unknown)[] = [];
    for (const [k, v] of params) {
        if (k === 'key' || k === 'prevent' || k === 'stop' || k === 'immediate') continue;
        const fn = DW_FORMATTERS.get(k);
        if (fn) steps.push(x => fn(x, v));
    }
    return (value: unknown) => steps.reduce((v, step) => step(v), value);
};

// `./key` on a row reads `row.item[key]` and subscribes to `row.subs[key]`.
// `./key` on a row reads `row.item[key]` and subscribes to `row.subs[key]`.
const rowSource = (row: Row, path: string): Source => ({
    read:      ()   => readPath(row.item, path),
    ref:       ()   => readPath(row.item, path),
    subscribe: (cb) => subscribe(row.subs, path, cb, readPath(row.item, path)),
});

export const firstPathSegment = (path: string): string =>
    path.split('/')[0] ?? '';

export const hasOwn = (obj: object, key: PropertyKey) =>
    Object.prototype.hasOwnProperty.call(obj, key);

const rowScope = (row: Row): SourceScope => ({
    source: path => hasOwn(row.item, firstPathSegment(path)) ? rowSource(row, path) : null,
    item:   () => row.item,
});

// The one resolver. Every consumer — `$`, `*`, `@`, child-wrapper props —
// turns a parsed address into a Source here; each owns its own miss policy.
export const resolve = (ctx: BindingContext, address: pURL): Source | null => {
    const { scope, depth, path, bare, host } = address;
    if (!bare) return null;
    switch (scope) {
        case 'wrapper': {
            const target = ctx.wrapper.ownerDocument.getElementById(host);
            if (!target?.matches('data-wrapper')) return null;
            return (target as Wrapper)._component?.source(path) ?? null;
        }
        case 'root':     return rootScope(ctx)?.source(path) ?? null;
        case 'row':      return rowScopeAt(ctx, depth)?.source(path) ?? null;
        case 'reserved': return null;
        case 'lexical':
            for (let c: BindingContext | null = ctx; c; c = c.parent) {
                const source = c.scope?.source(path);
                if (source) return source;
            }
            return null;
    }
};

const staticSource = (value: unknown): Source => ({
    read:      () => value,
    ref:       () => value,
    subscribe: cb => { cb(value); return () => {}; },
});

// `$`/`*` miss policy: an unresolved name or row path renders as a static
// literal, with a warning; a missing `//id/…` warns and stays inert.
const resolveValue = (ctx: BindingContext, address: pURL, raw: string): Source | null => {
    const source = resolve(ctx, address);
    if (source) return source;
    if (address.scope === 'wrapper') {
        console.warn(`data-wrapper: unresolved cross-wrapper binding "${raw}"`);
        return null;
    }
    if (!address.bare || (address.scope !== 'lexical' && address.scope !== 'row')) return null;
    console.warn(`data-wrapper: unresolved binding "${raw}" rendered as a static literal`);
    return staticSource(address.path);
};

// `@` is the platform's default-action model: dispatch a bubbling, cancelable
// CustomEvent named after the action, then run the action unless a listener
// cancelled it. With no action the event still goes out — a signal outward.
const wireEvent = (el: Element, type: string, address: pURL, raw: string, ctx: BindingContext) => {
    const { path, params } = address;
    if (!path) return;
    const source = resolve(ctx, address);
    const handler = () => { const fn = source?.ref(); return typeof fn === 'function' ? fn : null; };
    if (!handler()) {
        const why = source ? 'is not a function' : 'matches no action';
        console.warn(`data-wrapper: @${type}="${raw}" ${why}; dispatching the "${path}" event only`);
    }

    // Dispatch is synchronous, so any cycle (`@click="click"`, or two bindings
    // that trigger each other) re-enters a binding mid-dispatch and stops here.
    let dispatching = false;
    own(ctx, on(type, (e: Event) => {
        if (dispatching) return;
        if (params.has('prevent'))   e.preventDefault();
        if (params.has('stop'))      e.stopPropagation();
        if (params.has('immediate')) e.stopImmediatePropagation();
        const detail: DispatchDetail = { originalEvent: e, path, item: nearestItem(ctx) };
        const ev = new CustomEvent(path, { bubbles: true, cancelable: true, detail });
        let allowed: boolean;
        dispatching = true;
        try { allowed = el.dispatchEvent(ev); }
        finally { dispatching = false; }
        const fn = allowed ? handler() : null;
        if (fn) action(fn as (...args: unknown[]) => unknown)(ev);
    }, el));
};

export const wire = (
    el:   Element,
    attr: Attr,
    ctx:  BindingContext,
    load?: WrapperLoader,
) => {
    const { name, value } = attr;
    const token = name[0];
    const prop  = name.slice(1);
    const dwrl  = p(value);

    if (dwrl.scope === 'reserved') return;
    if (token === '@') return wireEvent(el, prop, dwrl, value, ctx);

    const source = resolveValue(ctx, dwrl, value);
    if (!source) return;
    const format = formatter(dwrl.params);

    if (token === '$') {
        const set    = bind(el, prop);
        const off    = source.subscribe(v => set(format(v)));
        own(ctx, off);
        return;
    }

    if (token === '*') {
        const factory = DW_DIRECTIVES.get(prop);
        if (!factory) throw new Error(`Unknown directive *${prop}`);
        const updater = factory({
            ...dwrl,
            ctx,
            el,
            wake:    (node, nextCtx) => wake(node, nextCtx, load),
            cleanup: off => own(ctx, off),
        });
        const off     = source.subscribe(v => updater(format(v)));
        own(ctx, off);
        return;
    }
};

const wakeNodes = (root: Element): Element[] => {
    const nodes: Element[] = [root];
    const visit = (node: Element) => {
        for (const child of [...node.children]) {
            if (child.namespaceURI === SVG_NAMESPACE) continue;
            nodes.push(child);
            if (child.tagName === 'DATA-WRAPPER') continue;
            visit(child);
        }
    };
    visit(root);
    return nodes;
};

const loadChildWrapper = (
    el:   Element,
    ctx:  BindingContext,
    load?: WrapperLoader,
) => {
    if (!load) return;
    const src = el.getAttribute('src');
    if (!src) return;

    const wrapper = el as Wrapper;
    if (wrapper._loadedSrc === src) return;

    // Child-load errors throw by default (ticket 005): propagate as an uncaught
    // rejection with src attribution rather than swallowing to the console.
    Promise.resolve(load(wrapper, src, ctx)).catch(err => {
        throw new Error(`<data-wrapper src="${src}"> failed to load`, { cause: err });
    });
};

export const wake = (
    root: Element,
    ctx:  BindingContext,
    load?: WrapperLoader,
) => {
    for (const el of wakeNodes(root)) {
        const isChildWrapper = el !== ctx.wrapper && el.tagName === 'DATA-WRAPPER';
        if (el.hasAttribute(LIVE)) continue;
        const attrs = [...el.attributes].filter(a => TOKENS.includes(a.name[0]));
        if (attrs.length) {
            el.setAttribute(LIVE, '');
            for (const a of attrs) wire(el, a, ctx, load);
        }
        if (isChildWrapper) loadChildWrapper(el, ctx, load);
    }
};

// --- *list + *if (directives on <template>) ----------------------------------

// reconcile diffs `data` against `cache` by identity (default key: `id`).
// Existing rows update in place via row.subs publish; new rows clone the
// template body and wake; missing rows tear down and detach.
const reconcile = (
    container: Element,
    data:      Item[],
    cache:     Map<unknown, Row>,
    tpl:       HTMLTemplateElement,
    keyProp:   string,
    ctx:       BindingContext,
    wakeNode:  DirectiveContext['wake'],
) => {
    const active = new Set<unknown>();
    const fresh: Row[] = [];
    let cursor: ChildNode | null = tpl.nextSibling;

    for (const item of data) {
        const id = item[keyProp] ?? JSON.stringify(item);
        active.add(id);

        let row = cache.get(id);
        if (!row) {
            const node = cloneTemplate(tpl)!;
            node.setAttribute('_key', String(id));
            row = { node, item, subs: {}, unsubs: [] };
            cache.set(id, row);
            fresh.push(row);
        } else {
            row.item = item;
            for (const ch in row.subs) publish(row.subs, ch, readPath(item, ch));
        }
        if (row.node.parentNode !== container || (row.node !== cursor && row.node.nextSibling !== cursor))
            container.insertBefore(row.node, cursor);
        cursor = row.node.nextSibling;
    }

    for (const [id, row] of cache) {
        if (active.has(id)) continue;
        unwire(row.unsubs);
        row.node.remove();
        cache.delete(id);
    }

    for (const row of fresh) wakeNode(row.node, childContext(ctx, row));
};

// `*list` lives on the <template>. The template's body is the row; the
// template's parent is the container. The template itself never renders.
const listDirective: DirectiveHandler = ({ ctx, el, params, wake, cleanup }) => {
    const tpl       = el as HTMLTemplateElement;
    const container = tpl.parentElement;
    if (!container) return () => {};

    const wrapper = ctx.wrapper;
    let cache = wrapper._listCache.get(container);
    if (!cache) { cache = new Map(); wrapper._listCache.set(container, cache); }

    cleanup(() => {
        for (const row of cache.values()) { unwire(row.unsubs); row.node.remove(); }
        cache.clear();
        wrapper._listCache.delete(container);
    });

    const keyProp = params.get('key') || 'id';

    return value => {
        const items = Array.isArray(value) ? value : [];
        if (items.length === 0) {
            for (const row of cache.values()) { unwire(row.unsubs); row.node.remove(); }
            cache.clear();
            return;
        }
        reconcile(container, items, cache, tpl, keyProp, ctx, wake);
    };
};

// `*if` also lives on the <template>. Truthy → clone the body in place; falsy →
// remove it. An anchor comment marks the slot so re-show appends at the same point.
const ifDirective: DirectiveHandler = ({ ctx, el, wake, cleanup }) => {
    const tpl    = el as HTMLTemplateElement;
    const anchor = document.createComment('dw-if');
    tpl.replaceWith(anchor);

    let live: Element | null = null;
    let liveUnsubs: Off[] = [];

    const disposeLive = () => {
        unwire(liveUnsubs);
        live?.remove();
        live = null;
        liveUnsubs = [];
    };
    cleanup(disposeLive);

    return value => {
        if (value && !live) {
            live = cloneTemplate(tpl);
            if (!live) return;
            liveUnsubs = [];
            anchor.parentNode!.insertBefore(live, anchor);
            wake(live, blockContext(ctx, liveUnsubs));
        } else if (!value && live) {
            disposeLive();
        }
    };
};

const isChildNode = (value: unknown): value is ChildNode =>
    value instanceof Node && 'remove' in value;

const isNodeList = (value: unknown): value is readonly ChildNode[] =>
    Array.isArray(value) && value.every(isChildNode);

const insertFragment = (
    anchor: ChildNode,
    fragment: DocumentFragment,
    ctx: BindingContext,
    wake: DirectiveContext['wake'],
    unsubs: Off[],
): ChildNode[] => {
    const nodes = [...fragment.childNodes];
    anchor.parentNode?.insertBefore(fragment, anchor);
    const nextCtx = blockContext(ctx, unsubs);
    for (const node of nodes)
        if (node instanceof Element) wake(node, nextCtx);
    return nodes;
};

// `*src` is a composition outlet. A resolved URL string loads a child wrapper;
// captured child nodes project by value; otherwise the template body is fallback.
const srcDirective: DirectiveHandler = ({ ctx, el, wake, cleanup }) => {
    const tpl    = el as HTMLTemplateElement;
    const anchor = document.createComment('dw-src');
    tpl.replaceWith(anchor);

    let liveNodes: ChildNode[] = [];
    let liveUnsubs: Off[] = [];

    const disposeLive = () => {
        unwire(liveUnsubs);
        for (const node of liveNodes) node.remove();
        liveNodes = [];
        liveUnsubs = [];
    };
    cleanup(disposeLive);

    return value => {
        disposeLive();
        liveUnsubs = [];

        if (typeof value === 'string') {
            const src = value.trim();
            if (src && anchor.parentNode) {
                const child = document.createElement('data-wrapper');
                child.setAttribute('src', src);
                anchor.parentNode.insertBefore(child, anchor);
                liveNodes = [child];
                wake(child, blockContext(ctx, liveUnsubs));
                return;
            }
        }

        if (isChildNode(value)) {
            if (value instanceof Element) value.removeAttribute('slot');
            anchor.parentNode?.insertBefore(value, anchor);
            liveNodes = [value];
            if (value instanceof Element) wake(value, blockContext(ctx, liveUnsubs));
            return;
        }

        if (isNodeList(value) && value.length) {
            const fragment = document.createDocumentFragment();
            for (const node of value) {
                if (node instanceof Element) node.removeAttribute('slot');
                fragment.append(node);
            }
            liveNodes = insertFragment(anchor, fragment, ctx, wake, liveUnsubs);
            return;
        }

        liveNodes = insertFragment(
            anchor,
            tpl.content.cloneNode(true) as DocumentFragment,
            ctx,
            wake,
            liveUnsubs,
        );
    };
};

DW_DIRECTIVES.set('list', listDirective);
DW_DIRECTIVES.set('if',   ifDirective);
DW_DIRECTIVES.set('src',  srcDirective);
