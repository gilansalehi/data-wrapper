import { type Off } from './utils.js';
export type Sub = (value: unknown) => void;
export type Item = Record<string, unknown>;
export declare class Cells {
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
export declare class Scope {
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
export declare const flush: () => void;
type Fn = (...args: any[]) => any;
export declare const isAction: (value: unknown) => boolean;
export declare function action<F extends Fn>(fn: F): F;
export declare function action<T extends Record<string, Fn>>(obj: T): T;
export {};
