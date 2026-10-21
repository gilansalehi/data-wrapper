import {
    Cells,
    firstPathSegment,
    hasOwn,
    type CapturedSlots,
    type Source,
    type SourceScope,
} from './engine.ts';
import { readPath, type Off } from './utils.ts';

// Named exports are the shared module scope. A default-export factory may
// return an instance scope for one mounted wrapper; instance names shadow
// module names.
export type ComponentModule = Readonly<Record<string, unknown>>;
export type ComponentInstance = Readonly<Record<string, unknown>>;
export type ComponentProps = Readonly<Record<string, unknown> & { url: string }>;
export type ComponentContext = Readonly<{
    wrapper: HTMLElement;
    url:     URL;
    params:  URLSearchParams;
    props:   ComponentProps;
    slots:   CapturedSlots;
    cleanup: (off: Off) => void;
}>;
export type ComponentFactory =
    (context: ComponentContext) => ComponentInstance | void;

const restPath = (path: string): string => {
    const i = path.indexOf('/');
    return i === -1 ? '' : path.slice(i + 1);
};

// Synchronizes a component module and optional instance with active DOM sinks.
// The runtime is a cell set (see `Cells`) whose reader looks a name up in the
// instance, then the module. Actions (invoked by `@` bindings or called
// directly) run inside a flush boundary so mutations reach subscribers without
// dependency tracking.
export class ComponentRuntime implements SourceScope {
    readonly root:     Element;
    readonly module:   ComponentModule;
    readonly instance?: ComponentInstance;

    private readonly cells = new Cells(name => this.reader(name));

    constructor(root: Element, module: ComponentModule, instance?: ComponentInstance) {
        this.root     = root;
        this.module   = module;
        this.instance = instance;
    }

    has(name: string): boolean {
        const key = firstPathSegment(name);
        return this.hasInstance(key) || (key !== 'default' && hasOwn(this.module, key));
    }

    source(name: string): Source | null {
        if (!this.has(name)) return null;
        return {
            read:      ()   => this.read(name),
            ref:       ()   => this.ref(name),
            subscribe: (cb) => this.cells.subscribe(name, cb),
        };
    }

    read(name: string): unknown {
        return this.reader(name)();
    }

    // The binding itself, uncalled: a function export comes back as the
    // function. Intermediate path segments still compute (`cart/add` calls a
    // computed `cart`, then reads `add`).
    ref(name: string): unknown {
        const key  = firstPathSegment(name);
        const rest = restPath(name);
        return rest ? readPath(this.value(key), rest) : this.exactValue(key);
    }

    destroy(): void {
        this.cells.clear();
    }

    private hasInstance(name: string): boolean {
        return !!this.instance && hasOwn(this.instance, name);
    }

    private exactValue(name: string): unknown {
        return this.hasInstance(name) ? this.instance![name] : this.module[name];
    }

    private value(name: string): unknown {
        const key  = firstPathSegment(name);
        const rest = restPath(name);
        const v    = this.exactValue(key);
        const base = typeof v === 'function' ? (v as () => unknown)() : v;
        return rest ? readPath(base, rest) : base;
    }

    // Namespace access preserves ESM live bindings; instance access triggers
    // any getter returned by the factory. Reader functions run with no args.
    private reader(name: string): () => unknown {
        if (!this.has(name)) {
            throw new Error(`Component binding "${name}" is not exported`);
        }
        return () => {
            return this.value(name);
        };
    }
}

// --- Public reactivity API ---------------------------------------------------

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
