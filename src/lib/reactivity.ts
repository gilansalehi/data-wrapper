// Reactivity: the one observable structure (`Cells`) and the two ways to
// trigger an update (`flush`, `action`). There is no dependency tracking: a
// flush re-reads every live cell and publishes the ones whose value changed
// by `Object.is`.
import type { Off } from './utils.ts';

export type Sub = (value: unknown) => void;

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
