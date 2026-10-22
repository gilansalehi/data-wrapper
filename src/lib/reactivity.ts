// Reactivity: the one observable structure (`Cells`), the one name scope built
// on it (`Scope`), and the two ways to trigger an update (`flush`, `action`).
// There is no dependency tracking: a flush re-reads every live cell and
// publishes the ones whose value changed by `Object.is`.
import { firstPathSegment, readPath, restPath, type Off } from './utils.ts';

export type Sub = (value: unknown) => void;
export type Item = Record<string, unknown>;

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

// What a binding resolves to. `read` is the bound value; `ref` is the binding
// itself, uncalled — what `@` needs to find an action.
export type Source = {
    read:      ()        => unknown;
    ref:       ()        => unknown;
    subscribe: (cb: Sub) => Off;
};

// How a scope finds a top-level name. `item` marks a row scope (`./`, `../`).
// `lexical` narrows what a bare name sees (default: everything `has` finds) —
// a `*for` row shows bare names only its alias.
export type Lookup = {
    has:      (key: string) => boolean;
    get:      (key: string) => unknown;
    item?:    () => Item;
    lexical?: (key: string) => boolean;
};

// A name scope: a lookup plus the cells bound to it. A component runtime looks
// names up on its instance, then its module; a `*list` row looks them up on its
// item. Either way a function is a computed value, called with no args on read,
// and the rest of the path is read from its result.
export class Scope {
    readonly item?: () => Item;
    private readonly lookup: Lookup;
    private readonly cells = new Cells(name => () => this.value(name));

    constructor(lookup: Lookup) {
        this.lookup = lookup;
        this.item   = lookup.item;
    }

    source(name: string, lexical = false): Source | null {
        const key = firstPathSegment(name);
        const { has, lexical: sees = has } = this.lookup;
        if (!(lexical ? sees(key) : has(key))) return null;
        return {
            read:      ()   => this.value(name),
            ref:       ()   => this.ref(name),
            subscribe: (cb) => this.cells.subscribe(name, cb),
        };
    }

    flush(): void {
        this.cells.flush();
    }

    destroy(): void {
        this.cells.clear();
    }

    private value(name: string): unknown {
        const v    = this.lookup.get(firstPathSegment(name));
        const base = typeof v === 'function' ? (v as () => unknown)() : v;
        return readPath(base, restPath(name));
    }

    // The binding uncalled: a function comes back as the function. Intermediate
    // segments still compute (`cart/add` calls a computed `cart`, then reads `add`).
    private ref(name: string): unknown {
        const rest = restPath(name);
        return rest
            ? readPath(this.value(firstPathSegment(name)), rest)
            : this.lookup.get(name);
    }
}

// Flush every live cell set synchronously — runtimes and rows alike: each
// re-reads its subscribed cells and publishes changed values via Object.is.
// Devs call this directly when their mutation happens outside an
// `action()`-wrapped call.
export const flush = (): void => {
    for (const cells of Cells.live) cells.flush();
};

// Microtask coalescing: nested action calls within the same task collapse into
// a single flush at the end of the microtask drain.
let _scheduled = false;
const _scheduleFlush = () => {
    if (_scheduled) return;
    _scheduled = true;
    queueMicrotask(() => { _scheduled = false; flush(); });
};

const ACTION = Symbol('dw:action');
type Fn = (...args: any[]) => any;

export const isAction = (value: unknown): boolean =>
    typeof value === 'function' && !!(value as Fn & { [ACTION]?: true })[ACTION];

// `action(fn)` wraps a function so every call schedules a global flush after
// it returns; if the call returns a Promise, the flush also runs after the
// Promise resolves. `action({a, b})` wraps each value in the object and
// returns a new object of the same shape.
//
// Double-wrap protection via the ACTION marker; double-flush prevention via
// microtask coalescing.
export function action<F extends Fn>(fn: F): F;
export function action<T extends Record<string, Fn>>(obj: T): T;
export function action(input: Fn | Record<string, Fn>): Fn | Record<string, Fn> {
    if (typeof input === 'function') {
        if ((input as Fn & { [ACTION]?: true })[ACTION]) return input;
        const wrapped = ((...args: unknown[]) => {
            let result;
            try { result = (input as Fn)(...args); }
            finally { _scheduleFlush(); }
            if (result instanceof Promise) result.finally(_scheduleFlush).catch(() => {});
            return result;
        }) as Fn & { [ACTION]: true };
        wrapped[ACTION] = true;
        return wrapped;
    }
    if (input && typeof input === 'object') {
        const out: Record<string, Fn> = {};
        for (const k of Object.keys(input)) out[k] = action(input[k]);
        return out;
    }
    throw new TypeError('action() expects a function or an object of functions');
}
