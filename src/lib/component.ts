// A component's name scope: its module exports, shadowed by the instance a
// default-export factory may return. It is a `Scope` (`reactivity.ts`), so its
// bindings update on every flush.
import { Scope } from './reactivity.ts';
import { hasOwn, type Off } from './utils.ts';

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

// Namespace access preserves ESM live bindings; instance access triggers any
// getter returned by the factory. `default` is the factory, never a binding.
export class ComponentRuntime extends Scope {
    constructor(module: ComponentModule, instance?: ComponentInstance) {
        const inInstance = (key: string) => !!instance && hasOwn(instance, key);
        super({
            has: key => inInstance(key) || (key !== 'default' && hasOwn(module, key)),
            get: key => inInstance(key) ? instance![key] : module[key],
        });
    }
}
