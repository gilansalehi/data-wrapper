import { Scope } from './reactivity.js';
import { type Off } from './utils.js';
export type ComponentModule = Readonly<Record<string, unknown>>;
export type ComponentInstance = Readonly<Record<string, unknown>>;
export type ComponentProps = Readonly<Record<string, unknown> & {
    url: string;
}>;
export type CapturedSlots = Readonly<Record<string, readonly ChildNode[]>>;
export type ComponentContext = Readonly<{
    wrapper: HTMLElement;
    url: URL;
    params: URLSearchParams;
    props: ComponentProps;
    slots: CapturedSlots;
    cleanup: (off: Off) => void;
}>;
export type ComponentFactory = (context: ComponentContext) => ComponentInstance | void;
export declare class ComponentRuntime extends Scope {
    constructor(module: ComponentModule, instance?: ComponentInstance);
}
