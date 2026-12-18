import { Scope, type Item, type Source, type Sub } from './reactivity.js';
import { pURL, type Off } from './utils.js';
export type { Item, Source };
export type BindingContext = {
    wrapper: Wrapper;
    scope: Scope | null;
    parent: BindingContext | null;
    unsubs: Off[];
};
export type Wrapper = HTMLElement & {
    _unsubs: Off[];
    _component?: Scope;
    _loadedSrc?: string;
};
export type DispatchDetail = {
    originalEvent: Event;
    path: string;
    item?: Item;
};
export type Owner = {
    ctx: BindingContext;
    cleanup: (off: Off) => void;
    dispose: Off;
};
export type RowOwner = Owner & {
    update: (item: Item) => void;
};
export interface DirectiveContext extends pURL {
    ctx: BindingContext;
    el: Element;
    wake: (node: Element, ctx: BindingContext) => void;
    cleanup: (off: Off) => void;
    block: () => Owner;
    row: (item: Item) => RowOwner;
}
export type DirectiveUpdater = Sub;
export type DirectiveHandler = ((ctx: DirectiveContext) => DirectiveUpdater) & {
    params?: readonly string[];
    alias?: boolean;
};
export type WrapperLoader = (wrapper: Wrapper, src: string, ctx?: BindingContext) => void | Promise<void>;
export declare const rootContext: (wrapper: Wrapper) => BindingContext;
export declare const nearestItem: (ctx: BindingContext) => Item | undefined;
export declare const resolve: (ctx: BindingContext, address: pURL) => Source | null;
export declare const wire: (el: Element, attr: Attr, ctx: BindingContext, load?: WrapperLoader) => void;
export declare const wake: (root: Element, ctx: BindingContext, load?: WrapperLoader) => void;
export declare const unwake: (wrapper: Wrapper) => void;
export declare const DW_DIRECTIVES: Map<string, DirectiveHandler>;
