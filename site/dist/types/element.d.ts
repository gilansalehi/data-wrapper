import { type WrapperLoader } from './engine.js';
import { ComponentRuntime, type ComponentModule } from './component.js';
import { type Off } from './utils.js';
type ImportShim = (specifier: string) => Promise<ComponentModule>;
export declare const loadShim: () => Promise<ImportShim>;
export declare class DataWrapper extends HTMLElement {
    _unsubs: Off[];
    _component?: ComponentRuntime;
    _loadedSrc?: string;
    private _disconnectQueued;
    constructor();
    connectedCallback(): void;
    disconnectedCallback(): void;
}
export declare const load: WrapperLoader;
export {};
