// Generated from src/lib; do not edit.
declare namespace _dw_component {
import CapturedSlots = _dw_engine.CapturedSlots;
import Source = _dw_engine.Source;
import SourceScope = _dw_engine.SourceScope;
import Station = _dw_engine.Station;
import Sub = _dw_engine.Sub;
import Off = _dw_utils.Off;
export type ComponentModule = Readonly<Record<string, unknown>>;
export type ComponentInstance = Readonly<Record<string, unknown>>;
export type ComponentProps = Readonly<Record<string, unknown> & {
    url: string;
}>;
export type ComponentContext = Readonly<{
    wrapper: HTMLElement;
    url: URL;
    params: URLSearchParams;
    props: ComponentProps;
    slots: CapturedSlots;
    cleanup: (off: Off) => void;
}>;
export type ComponentFactory = (context: ComponentContext) => ComponentInstance | void;
export class ComponentRuntime implements SourceScope {
    static readonly all: Set<ComponentRuntime>;
    readonly root: Element;
    readonly module: ComponentModule;
    readonly instance?: ComponentInstance;
    readonly station: Station;
    private readonly outputs;
    private readonly actions;
    private flushing;
    private pending;
    constructor(root: Element, module: ComponentModule, instance?: ComponentInstance);
    has(name: string): boolean;
    source(name: string): Source | null;
    read(name: string): unknown;
    subscribe(name: string, sub: Sub): Off;
    flush(): void;
    activateAction(name: string): Off | null;
    destroy(): void;
    private hasInstance;
    private exactValue;
    private value;
    private reader;
}
export const flush: () => void;
type Fn = (...args: any[]) => any;
export function action<F extends Fn>(fn: F): F;
export function action<T extends Record<string, Fn>>(obj: T): T;
}

declare namespace _dw_engine {
import Off = _dw_utils.Off;
import pURL = _dw_utils.pURL;
export type Sub = (value: unknown) => void;
export type Subs = Sub[];
export type Station = Record<string, Subs>;
export type Item = Record<string, unknown>;
export type Row = {
    node: Element;
    item: Item;
    subs: Station;
    unsubs: Off[];
};
export type ListCache = Map<Element, Map<unknown, Row>>;
export type CapturedSlots = Readonly<Record<string, readonly ChildNode[]>>;
export type BindingContext = {
    wrapper: Wrapper;
    scope: SourceScope | null;
    parent: BindingContext | null;
    unsubs: Off[];
};
export type Source = {
    read: () => unknown;
    subscribe: (cb: Sub) => Off;
};
export type SourceScope = {
    source: (path: string) => Source | null;
    item?: () => Item | undefined;
};
export type ComponentBindingRuntime = SourceScope & {
    has: (name: string) => boolean;
    activateAction: (name: string) => Off | null;
    destroy: () => void;
};
export type Wrapper = HTMLElement & {
    _unsubs: Off[];
    _listCache: ListCache;
    _component?: ComponentBindingRuntime;
    _loadedSrc?: string;
};
export type DispatchDetail = {
    originalEvent: Event;
    path: string;
    isRel: boolean;
    item?: Item;
};
export interface DirectiveContext extends pURL {
    ctx: BindingContext;
    el: Element;
    wake: (node: Element, ctx: BindingContext) => void;
    cleanup: (off: Off) => void;
}
export type DirectiveUpdater = Sub;
export type DirectiveHandler = (ctx: DirectiveContext) => DirectiveUpdater;
export type Formatter = (value: unknown, arg?: unknown) => unknown;
export type WrapperLoader = (wrapper: Wrapper, src: string, ctx?: BindingContext) => void | Promise<void>;
export const rootContext: (wrapper: Wrapper) => BindingContext;
export const nearestItem: (ctx: BindingContext) => Item | undefined;
export const subscribe: (st: Station, ch: string, sub: Sub, value: unknown) => Off;
export const publish: (st: Station, ch: string, value: unknown) => void;
export const unwire: (offs: Off[]) => void;
export const unwake: (wrapper: Wrapper) => void;
export const captureSlots: (wrapper: Element) => CapturedSlots;
export const DW_DIRECTIVES: Map<string, DirectiveHandler>;
export const DW_FORMATTERS: Map<string, Formatter>;
export const PROP_ALIASES: Record<string, string>;
export const bind: (el: Element, prop: string) => Sub;
export const resolveSource: (ctx: BindingContext, path: string, isRel: boolean, parent?: number, raw?: string, host?: string) => Source | null;
export const wire: (el: Element, attr: Attr, ctx: BindingContext, load?: WrapperLoader) => void;
export const wake: (root: Element, ctx: BindingContext, load?: WrapperLoader) => void;
}

declare namespace _dw_utils {
export type Off = () => void;
export type pURL = {
    path: string;
    isRel: boolean;
    parent: number;
    params: URLSearchParams;
    host: string;
    protocol: string;
};
export const pURL: (raw: string) => pURL;
export const p: (raw: string) => pURL;
export const readPath: (obj: unknown, path: string) => unknown;
type Ctx = Element | Document | DocumentFragment;
export const q: (s: string, ctx?: Ctx) => Element[];
export const emit: (name: string, detail?: unknown, ctx?: Ctx) => boolean;
export const on: (name: string, cb: EventListener, ctx?: Ctx) => Off;
export const cloneTemplate: (tpl: HTMLTemplateElement) => Element | null;
}

export import action = _dw_component.action;
export import flush = _dw_component.flush;
export import ComponentContext = _dw_component.ComponentContext;
export import ComponentFactory = _dw_component.ComponentFactory;
export import ComponentInstance = _dw_component.ComponentInstance;
export import ComponentModule = _dw_component.ComponentModule;
export import ComponentProps = _dw_component.ComponentProps;
export import DW_DIRECTIVES = _dw_engine.DW_DIRECTIVES;
export import DW_FORMATTERS = _dw_engine.DW_FORMATTERS;
export import nearestItem = _dw_engine.nearestItem;
export import DirectiveContext = _dw_engine.DirectiveContext;
export import DirectiveHandler = _dw_engine.DirectiveHandler;
export import DirectiveUpdater = _dw_engine.DirectiveUpdater;
export import DispatchDetail = _dw_engine.DispatchDetail;
export import Formatter = _dw_engine.Formatter;
export import Item = _dw_engine.Item;
export import emit = _dw_utils.emit;
export import on = _dw_utils.on;
export import p = _dw_utils.p;
export import pURL = _dw_utils.pURL;
export import q = _dw_utils.q;
export import Off = _dw_utils.Off;
