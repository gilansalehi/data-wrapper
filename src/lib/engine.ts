import { p, on, readPath, type Off, type pURL } from './utils.ts';
import { action, isAction } from './component.ts';
import { ifDirective, listDirective, srcDirective } from './directives.ts';

// --- types -------------------------------------------------------------------

export type Sub      = (value: unknown) => void;
export type Item     = Record<string, unknown>;
export type CapturedSlots = Readonly<Record<string, readonly ChildNode[]>>;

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

export type SourceScope = {
    source: (path: string) => Source | null;
    item?:  () => Item | undefined;
};

export type ComponentBindingRuntime = SourceScope & {
    destroy: () => void;
};

export type Wrapper = HTMLElement & {
    _unsubs:     Off[];
    _component?: ComponentBindingRuntime;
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
export type Formatter        = (value: unknown, arg?: unknown) => unknown;
export type WrapperLoader    = (wrapper: Wrapper, src: string, ctx?: BindingContext) => void | Promise<void>;

export const rootContext = (wrapper: Wrapper): BindingContext =>
    ({ wrapper, scope: wrapper._component ?? null, parent: null, unsubs: wrapper._unsubs });

// A child owner. Its disposer is registered with the parent, so it runs when
// the parent is disposed; disposing it first unregisters it.
const ownedContext = (parent: BindingContext, scope: SourceScope | null): [BindingContext, Off] => {
    const ctx: BindingContext = { wrapper: parent.wrapper, scope, parent, unsubs: [] };
    const dispose = () => {
        const i = parent.unsubs.indexOf(dispose);
        if (i !== -1) parent.unsubs.splice(i, 1);
        unwire(ctx.unsubs);
    };
    parent.unsubs.push(dispose);
    return [ctx, dispose];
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

const own = (ctx: BindingContext, off: Off) => {
    ctx.unsubs.push(off);
};

// --- cells -------------------------------------------------------------------

type Cell = { read: () => unknown; value: unknown; subs: Sub[] };

// The one observable structure. A cell is a named value with subscribers: it is
// re-read on every flush and published only when it changed by `Object.is`.
// Component runtimes and list rows are both cell sets — they differ only in
// how a name is read. A set is live (visited by `flush()`) while anything
// subscribes to it, so disposing its bindings is all the teardown it needs.
export class Cells {
    static readonly live = new Set<Cells>();

    private readonly cells = new Map<string, Cell>();
    private readonly reader: (name: string) => () => unknown;
    private flushing = false;
    private pending  = false;

    constructor(reader: (name: string) => () => unknown) {
        this.reader = reader;
    }

    // A new subscriber is called at once with the current value.
    subscribe(name: string, sub: Sub): Off {
        let cell = this.cells.get(name);
        if (!cell) {
            const read = this.reader(name);
            cell = { read, value: read(), subs: [] };
            this.cells.set(name, cell);
            Cells.live.add(this);
            if (this.flushing) this.pending = true;
        }
        const c = cell;
        c.subs.push(sub);
        sub(c.value);
        return () => {
            const i = c.subs.indexOf(sub);
            if (i !== -1) c.subs.splice(i, 1);
            if (c.subs.length || this.cells.get(name) !== c) return;
            this.cells.delete(name);
            if (!this.cells.size) Cells.live.delete(this);
        };
    }

    flush(): void {
        if (this.flushing) { this.pending = true; return; }
        this.flushing = true;
        try {
            do {
                this.pending = false;
                for (const [name, cell] of [...this.cells]) {
                    if (this.cells.get(name) !== cell) continue;
                    const value = cell.read();
                    if (Object.is(value, cell.value)) continue;
                    cell.value = value;
                    for (const sub of [...cell.subs]) sub(value);
                }
            } while (this.pending);
        } finally {
            this.flushing = false;
        }
    }

    clear(): void {
        Cells.live.delete(this);
        this.cells.clear();
    }
}

// Empties the list before running it, so a child disposer that unregisters
// itself mid-run can't make the loop skip a sibling.
export const unwire = (offs: Off[]) => { for (const off of offs.splice(0)) off(); };

export const unwake = (wrapper: Wrapper) => {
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

// A registry is a Map whose `set` refuses what can never work, the way
// `customElements.define` does: a name no binding can reach, or one already
// taken. To replace an entry on purpose, `delete` it first.
class Registry<V> extends Map<string, V> {
    private readonly kind:  string;
    private readonly valid: RegExp;
    private readonly rule:  string;

    constructor(kind: string, valid: RegExp, rule: string) {
        super();
        this.kind  = kind;
        this.valid = valid;
        this.rule  = rule;
    }

    override set(name: string, value: V): this {
        if (!this.valid.test(name))
            throw new Error(`data-wrapper: ${this.kind} name "${name}" can never match: ${this.rule}`);
        if (this.has(name))
            throw new Error(`data-wrapper: ${this.kind} "${name}" is already registered; delete it first to replace it`);
        return super.set(name, value);
    }
}

// Directive names come from attribute names, which the HTML parser lowercases.
export const DW_DIRECTIVES: Map<string, DirectiveHandler> = new Registry(
    'directive', /^[a-z][a-z0-9_.-]*$/, 'attribute names are lowercase',
);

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

// Formatter names are query-param keys, so they can't hold URL delimiters.
export const DW_FORMATTERS: Map<string, Formatter> = new Registry(
    'formatter', /^[^\s&=?#/]+$/, 'query-param keys cannot contain whitespace, &, =, ?, #, or /',
);
for (const [name, fn] of [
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
] as [string, Formatter][]) DW_FORMATTERS.set(name, fn);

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

// The parser lowercases attribute names, so `$ariaLabel` arrives as
// `arialabel`. `$` matches it case-insensitively against the element's
// writable properties (`ariaLabel`, `tabIndex`, `readOnly`) and writes the
// property; with no match it sets the attribute. Methods never match.
const writable = (d: PropertyDescriptor) =>
    !!d.set || (!!d.writable && typeof d.value !== 'function');

const propIndex = new WeakMap<object, Map<string, string>>();

const indexProps = (obj: object, index: Map<string, string>) => {
    for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(obj)))
        if (writable(d) && !index.has(k.toLowerCase())) index.set(k.toLowerCase(), k);
};

const propertyFor = (el: Element, name: string): string | null => {
    const own = new Map<string, string>();
    indexProps(el, own);
    const proto = Object.getPrototypeOf(el);
    let index = propIndex.get(proto);
    if (!index) {
        index = new Map();
        for (let o = proto; o; o = Object.getPrototypeOf(o)) indexProps(o, index);
        propIndex.set(proto, index);
    }
    const key = name.toLowerCase();
    return own.get(key) ?? index.get(key) ?? null;
};

const setter = (el: Element, name: string): Sub => {
    const prop    = propertyFor(el, name);
    const urlProp = name.toLowerCase();
    return val => {
        if (URL_ATTRS.has(urlProp) && !isAllowedUrl(urlProp, val)) {
            console.warn(`data-wrapper: blocked disallowed URL scheme in ${name}="${String(val)}"`);
            return;
        }
        if (prop) (el as unknown as Record<string, unknown>)[prop] = prop === 'textContent' ? String(val ?? '') : val;
        else el.setAttribute(name, String(val));
    };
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
        const set  = setter(el, 'className');
        return v => { if (v == null) return;
            set((base + ' ' + String(v)).replace(/\s+/g, ' ').trim());
        };
    }
    return setter(el, PROP_ALIASES[prop] || prop);
};

// --- wire / wake -------------------------------------------------------------

const TOKENS    = '@$*';
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const LIVE      = '_live';

// Every param has an owner: the consumer (`key` for `*list`, the event
// modifiers for `@`) or a registered formatter. Anything else is a typo.
const unknownParam = (k: string, attr: Attr): never => {
    throw new Error(`data-wrapper: unknown param "?${k}" in ${attr.name}="${attr.value}"`);
};

const formatter = (params: URLSearchParams, consumed: readonly string[], attr: Attr) => {
    const steps: ((v: unknown) => unknown)[] = [];
    for (const [k, v] of params) {
        if (consumed.includes(k)) continue;
        const fn = DW_FORMATTERS.get(k) ?? unknownParam(k, attr);
        steps.push(x => fn(x, v));
    }
    return (value: unknown) => steps.reduce((v, step) => step(v), value);
};

const EVENT_MODIFIERS = ['prevent', 'stop', 'immediate'] as const;

export const firstPathSegment = (path: string): string =>
    path.split('/')[0] ?? '';

export const hasOwn = (obj: object, key: PropertyKey) =>
    Object.prototype.hasOwnProperty.call(obj, key);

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

const ownerOf = (parent: BindingContext, scope: SourceScope | null): Owner => {
    const [ctx, dispose] = ownedContext(parent, scope);
    return { ctx, cleanup: off => own(ctx, off), dispose };
};

// The public scope helper: a child owner whose bindings see `item` first.
const rowOwnerOf = (parent: BindingContext, item: Item): RowOwner => {
    const row: Row = { item, cells: new Cells(path => () => readPath(row.item, path)) };
    return {
        ...ownerOf(parent, rowScope(row)),
        update: next => { row.item = next; row.cells.flush(); },
    };
};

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
const wireEvent = (el: Element, attr: Attr, address: pURL, ctx: BindingContext) => {
    const { path, params } = address;
    const type = attr.name.slice(1);
    const raw  = attr.value;
    if (!path) return;
    for (const k of params.keys())
        if (!(EVENT_MODIFIERS as readonly string[]).includes(k)) unknownParam(k, attr);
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
    const dwrl  = p(value);

    if (dwrl.scope === 'reserved') return;
    if (token === '@') return wireEvent(el, attr, dwrl, ctx);

    if (token === '$') {
        const format = formatter(dwrl.params, [], attr);
        const source = resolveValue(ctx, dwrl, value);
        if (!source) return;
        refuseAction(source, attr);
        const set = bind(el, prop);
        own(ctx, source.subscribe(v => set(format(v))));
        return;
    }

    if (token === '*') {
        const handler = DW_DIRECTIVES.get(prop);
        if (!handler) throw new Error(`Unknown directive *${prop}`);
        const format = formatter(dwrl.params, handler.params ?? [], attr);
        const source = resolveValue(ctx, dwrl, value);
        if (!source) return;
        refuseAction(source, attr);
        const updater = handler({
            ...dwrl,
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

DW_DIRECTIVES.set('list', listDirective);
DW_DIRECTIVES.set('if',   ifDirective);
DW_DIRECTIVES.set('src',  srcDirective);
