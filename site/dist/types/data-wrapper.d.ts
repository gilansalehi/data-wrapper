// Generated from src/lib; do not edit.
declare namespace _dw_reactivity {
import Off = _dw_utils.Off;
export type Sub = (value: unknown) => void;
export type Item = Record<string, unknown>;
export class Cells {
    static readonly live: Set<Cells>;
    private readonly cells;
    private readonly reader;
    private flushing;
    private pending;
    constructor(reader: (name: string) => () => unknown);
    subscribe(name: string, sub: Sub): Off;
    flush(): void;
    clear(): void;
}
export type Source = {
    read: () => unknown;
    ref: () => unknown;
    subscribe: (cb: Sub) => Off;
};
export type Lookup = {
    has: (key: string) => boolean;
    get: (key: string) => unknown;
    item?: () => Item;
    lexical?: (key: string) => boolean;
};
export class Scope {
    readonly item?: () => Item;
    private readonly lookup;
    private readonly cells;
    constructor(lookup: Lookup);
    source(name: string, lexical?: boolean): Source | null;
    flush(): void;
    destroy(): void;
    private value;
    private ref;
}
export const flush: () => void;
type Fn = (...args: any[]) => any;
export const isAction: (value: unknown) => boolean;
export function action<F extends Fn>(fn: F): F;
export function action<T extends Record<string, Fn>>(obj: T): T;
}

declare namespace _dw_utils {
export type Off = () => void;
export type Scope = 'lexical' | 'row' | 'root' | 'wrapper' | 'reserved';
export type pURL = {
    scope: Scope;
    depth: number;
    path: string;
    bare: boolean;
    params: URLSearchParams;
    host: string;
    protocol: string;
};
export const pURL: (raw: string) => pURL;
export const firstPathSegment: (path: string) => string;
export const restPath: (path: string) => string;
export const hasOwn: (obj: object, key: PropertyKey) => boolean;
export const readPath: (obj: unknown, path: string) => unknown;
type Ctx = Element | Document | DocumentFragment;
export const q: (s: string, ctx?: Ctx) => Element[];
export const emit: (name: string, detail?: unknown, ctx?: Ctx) => boolean;
export const on: (name: string, cb: EventListener, ctx?: Ctx) => Off;
export class Registry<V> extends Map<string, V> {
    private readonly kind;
    private readonly valid;
    private readonly rule;
    constructor(kind: string, valid: RegExp, rule: string);
    set(name: string, value: V): this;
}
}

declare namespace _dw_component {
import Scope = _dw_reactivity.Scope;
import Off = _dw_utils.Off;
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
export class ComponentRuntime extends Scope {
    constructor(module: ComponentModule, instance?: ComponentInstance);
}
}

declare namespace _dw_engine {
import Scope = _dw_reactivity.Scope;
import Item = _dw_reactivity.Item;
import Source = _dw_reactivity.Source;
import Sub = _dw_reactivity.Sub;
import pURL = _dw_utils.pURL;
import Off = _dw_utils.Off;
export import Item = _dw_reactivity.Item;
export import Source = _dw_reactivity.Source;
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
export const rootContext: (wrapper: Wrapper) => BindingContext;
export const nearestItem: (ctx: BindingContext) => Item | undefined;
export const resolve: (ctx: BindingContext, address: pURL) => Source | null;
export const wire: (el: Element, attr: Attr, ctx: BindingContext, load?: WrapperLoader) => void;
export const wake: (root: Element, ctx: BindingContext, load?: WrapperLoader) => void;
export const unwake: (wrapper: Wrapper) => void;
export const DW_DIRECTIVES: Map<string, DirectiveHandler>;
}

declare namespace _dw_formatters {
export type Formatter = (value: unknown, arg?: unknown) => unknown;
export const unknownParam: (k: string, attr: Attr) => never;
export const formatter: (params: URLSearchParams, consumed: readonly string[], attr: Attr) => (value: unknown) => unknown;
export const DW_FORMATTERS: Map<string, Formatter>;
}

export import action = _dw_reactivity.action;
export import flush = _dw_reactivity.flush;
export import ComponentContext = _dw_component.ComponentContext;
export import ComponentFactory = _dw_component.ComponentFactory;
export import ComponentInstance = _dw_component.ComponentInstance;
export import ComponentModule = _dw_component.ComponentModule;
export import ComponentProps = _dw_component.ComponentProps;
export import DW_DIRECTIVES = _dw_engine.DW_DIRECTIVES;
export import nearestItem = _dw_engine.nearestItem;
export import DW_FORMATTERS = _dw_formatters.DW_FORMATTERS;
export import Formatter = _dw_formatters.Formatter;
export import DirectiveContext = _dw_engine.DirectiveContext;
export import DirectiveHandler = _dw_engine.DirectiveHandler;
export import DirectiveUpdater = _dw_engine.DirectiveUpdater;
export import DispatchDetail = _dw_engine.DispatchDetail;
export import Item = _dw_engine.Item;
export import Owner = _dw_engine.Owner;
export import RowOwner = _dw_engine.RowOwner;
export import emit = _dw_utils.emit;
export import on = _dw_utils.on;
export import pURL = _dw_utils.pURL;
export import q = _dw_utils.q;
export import Off = _dw_utils.Off;
export import Scope = _dw_utils.Scope;
