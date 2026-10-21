// The binding engine: walks a view's DOM (`wake`), resolves each token
// attribute's address against the owner tree (`resolve`), and wires it to a
// sink (`wire`). Reading order: types → owner tree → rows → resolve → wire →
// wake.
import { bind } from './bind.ts';
import { ifDirective, listDirective, srcDirective } from './directives.ts';
import { formatter, unknownParam } from './formatters.ts';
import { action, Cells, isAction, type Sub } from './reactivity.ts';
import {
    firstPathSegment,
    hasOwn,
    on,
    pURL,
    readPath,
    Registry,
    type Off,
} from './utils.ts';

// --- types -------------------------------------------------------------------

export type Item = Record<string, unknown>;

// A binding context is both a name scope and a lifetime owner. `unsubs` holds
// everything this context owns — subscriptions, listeners, DOM it inserted,
// and the disposers of its child contexts — so disposing a context disposes
// its whole subtree. The root context's list is `wrapper._unsubs`.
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

// A name scope: the component runtime (module + instance) or a row (its item).
export type SourceScope = {
    source: (path: string) => Source | null;
    item?:  () => Item | undefined;
};

export type Wrapper = HTMLElement & {
    _unsubs:     Off[];
    _component?: SourceScope & { destroy: () => void };
    _loadedSrc?: string;
};

export type DispatchDetail = {
    originalEvent: Event;
    path:          string;
    item?:         Item;
};

// A child owner a directive creates. Wake DOM under `ctx`; register anything
// it should tear down (DOM it inserted, timers) with `cleanup`; `dispose`
// tears the whole subtree down. The parent's teardown disposes it too.
export type Owner = {
    ctx:     BindingContext;
    cleanup: (off: Off) => void;
    dispose: Off;
};
// A row owner adds a name scope: bindings under `ctx` resolve against the
// item first. `update(item)` swaps the item and refreshes those bindings.
export type RowOwner = Owner & { update: (item: Item) => void };

export interface DirectiveContext extends pURL {
    ctx:     BindingContext;
    el:      Element;
    wake:    (node: Element, ctx: BindingContext) => void;
    cleanup: (off: Off) => void;
    block:   () => Owner;
    row:     (item: Item) => RowOwner;
}
export type DirectiveUpdater = Sub;
// `params` lists the query params the directive reads itself (like
// `observedAttributes`); every other param on the binding must be a formatter.
export type DirectiveHandler = ((ctx: DirectiveContext) => DirectiveUpdater) & {
    params?: readonly string[];
};
export type WrapperLoader = (wrapper: Wrapper, src: string, ctx?: BindingContext) => void | Promise<void>;

// --- owner tree --------------------------------------------------------------

export const rootContext = (wrapper: Wrapper): BindingContext =>
    ({ wrapper, scope: wrapper._component ?? null, parent: null, unsubs: wrapper._unsubs });

const own = (ctx: BindingContext, off: Off) => {
    ctx.unsubs.push(off);
};

// Empties the list before running it, so a child disposer that unregisters
// itself mid-run can't make the loop skip a sibling.
const unwire = (offs: Off[]) => { for (const off of offs.splice(0)) off(); };

// A child owner. Its disposer is registered with the parent, so the parent's
// teardown runs it; disposing it first unregisters it.
const ownerOf = (parent: BindingContext, scope: SourceScope | null): Owner => {
    const ctx: BindingContext = { wrapper: parent.wrapper, scope, parent, unsubs: [] };
    const dispose = () => {
        const i = parent.unsubs.indexOf(dispose);
        if (i !== -1) parent.unsubs.splice(i, 1);
        unwire(ctx.unsubs);
    };
    parent.unsubs.push(dispose);
    return { ctx, cleanup: off => own(ctx, off), dispose };
};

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

// --- rows --------------------------------------------------------------------

// A row is a cell set whose reader is `readPath(row.item, path)`: `./key`
// reads the current item, so a reassigned or mutated field shows up on the
// next flush like any runtime binding.
type Row = { item: Item; cells: Cells };

const rowSource = (row: Row, path: string): Source => ({
    read:      ()   => readPath(row.item, path),
    ref:       ()   => readPath(row.item, path),
    subscribe: (cb) => row.cells.subscribe(path, cb),
});

const rowScope = (row: Row): SourceScope => ({
    source: path => hasOwn(row.item, firstPathSegment(path)) ? rowSource(row, path) : null,
    item:   () => row.item,
});

// `DirectiveContext.row(item)`: a child owner whose bindings see `item` first.
const rowOwnerOf = (parent: BindingContext, item: Item): RowOwner => {
    const row: Row = { item, cells: new Cells(path => () => readPath(row.item, path)) };
    return {
        ...ownerOf(parent, rowScope(row)),
        update: next => { row.item = next; row.cells.flush(); },
    };
};

// --- resolve -----------------------------------------------------------------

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

// --- wire --------------------------------------------------------------------

const EVENT_MODIFIERS = ['prevent', 'stop', 'immediate'];

// `@` is the platform's default-action model: dispatch a bubbling, cancelable
// CustomEvent named after the action, then run the action unless a listener
// cancelled it. With no action the event still goes out — a signal outward.
const wireEvent = (el: Element, attr: Attr, address: pURL, ctx: BindingContext) => {
    const { path, params } = address;
    const type = attr.name.slice(1);
    const raw  = attr.value;
    if (!path) return;
    for (const k of params.keys()) if (!EVENT_MODIFIERS.includes(k)) unknownParam(k, attr);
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

// `$` and `*` read a function export as a computed value, calling it on every
// flush. An `action()` schedules a flush when called, so reading one as a value
// loops; it is a writer, and writers belong on `@`. Plain functions can't be
// told apart from computed values, so only `action()`-wrapped ones are caught.
const refuseAction = (source: Source, attr: Attr) => {
    if (!isAction(source.ref())) return;
    throw new Error(
        `data-wrapper: ${attr.name}="${attr.value}" reads an action as a value; ` +
        `bind actions with @event (e.g. @click="${attr.value}")`
    );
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
    const address = pURL(value);

    if (address.scope === 'reserved') return;
    if (token === '@') return wireEvent(el, attr, address, ctx);

    if (token === '$') {
        const format = formatter(address.params, [], attr);
        const source = resolveValue(ctx, address, value);
        if (!source) return;
        refuseAction(source, attr);
        const set = bind(el, prop);
        own(ctx, source.subscribe(v => set(format(v))));
        return;
    }

    if (token === '*') {
        const handler = DW_DIRECTIVES.get(prop);
        if (!handler) throw new Error(`Unknown directive *${prop}`);
        const format = formatter(address.params, handler.params ?? [], attr);
        const source = resolveValue(ctx, address, value);
        if (!source) return;
        refuseAction(source, attr);
        const updater = handler({
            ...address,
            ctx,
            el,
            wake:    (node, nextCtx) => wake(node, nextCtx, load),
            cleanup: off => own(ctx, off),
            block:   () => ownerOf(ctx, null),
            row:     item => rowOwnerOf(ctx, item),
        });
        own(ctx, source.subscribe(v => updater(format(v))));
        return;
    }
};

// --- wake --------------------------------------------------------------------

const TOKENS        = '@$*';
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const LIVE          = '_live';

// Every element under `root`, stopping at child wrappers (they wire
// themselves) and skipping SVG subtrees.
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

export const unwake = (wrapper: Wrapper) => {
    unwire(wrapper._unsubs);
    for (const el of wakeNodes(wrapper)) el.removeAttribute(LIVE);
};

// --- directives registry -----------------------------------------------------

// Directive names come from attribute names, which the HTML parser lowercases.
export const DW_DIRECTIVES: Map<string, DirectiveHandler> = new Registry(
    'directive', /^[a-z][a-z0-9_.-]*$/, 'attribute names are lowercase',
);

DW_DIRECTIVES.set('list', listDirective);
DW_DIRECTIVES.set('if',   ifDirective);
DW_DIRECTIVES.set('src',  srcDirective);
