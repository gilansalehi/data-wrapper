// A component's name scope: its module exports, shadowed by the instance a
// default-export factory may return. The runtime is a cell set (`Cells`)
// whose reader looks a name up here, so its bindings update on every flush.
import type { SourceScope, Source } from './engine.ts';
import { Cells } from './reactivity.ts';
import { firstPathSegment, hasOwn, readPath, restPath, type Off } from './utils.ts';

// Named exports are the shared module scope. A default-export factory may
// return an instance scope for one mounted wrapper; instance names shadow
// module names.
export type ComponentModule = Readonly<Record<string, unknown>>;
export type ComponentInstance = Readonly<Record<string, unknown>>;
export type ComponentProps = Readonly<Record<string, unknown> & { url: string }>;
export type CapturedSlots = Readonly<Record<string, readonly ChildNode[]>>;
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

export class ComponentRuntime implements SourceScope {
    private readonly module:    ComponentModule;
    private readonly instance?: ComponentInstance;
    private readonly cells = new Cells(name => () => this.value(name));

    constructor(module: ComponentModule, instance?: ComponentInstance) {
        this.module   = module;
        this.instance = instance;
    }

    source(name: string): Source | null {
        const key = firstPathSegment(name);
        if (!this.hasInstance(key) && (key === 'default' || !hasOwn(this.module, key))) return null;
        return {
            read:      ()   => this.value(name),
            ref:       ()   => this.ref(name),
            subscribe: (cb) => this.cells.subscribe(name, cb),
        };
    }

    destroy(): void {
        this.cells.clear();
    }

    private hasInstance(key: string): boolean {
        return !!this.instance && hasOwn(this.instance, key);
    }

    // Namespace access preserves ESM live bindings; instance access triggers
    // any getter returned by the factory.
    private exactValue(key: string): unknown {
        return this.hasInstance(key) ? this.instance![key] : this.module[key];
    }

    // The bound value: a function export is a computed value, called with no
    // args; the rest of the path is read from its result.
    private value(name: string): unknown {
        const v    = this.exactValue(firstPathSegment(name));
        const base = typeof v === 'function' ? (v as () => unknown)() : v;
        return readPath(base, restPath(name));
    }

    // The binding itself, uncalled: a function export comes back as the
    // function. Intermediate path segments still compute (`cart/add` calls a
    // computed `cart`, then reads `add`).
    private ref(name: string): unknown {
        const rest = restPath(name);
        return rest
            ? readPath(this.value(firstPathSegment(name)), rest)
            : this.exactValue(name);
    }
}
