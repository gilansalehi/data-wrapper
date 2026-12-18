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
export declare const pURL: (raw: string) => pURL;
export declare const firstPathSegment: (path: string) => string;
export declare const restPath: (path: string) => string;
export declare const hasOwn: (obj: object, key: PropertyKey) => boolean;
export declare const readPath: (obj: unknown, path: string) => unknown;
type Ctx = Element | Document | DocumentFragment;
export declare const q: (s: string, ctx?: Ctx) => Element[];
export declare const emit: (name: string, detail?: unknown, ctx?: Ctx) => boolean;
export declare const on: (name: string, cb: EventListener, ctx?: Ctx) => Off;
export declare class Registry<V> extends Map<string, V> {
    private readonly kind;
    private readonly valid;
    private readonly rule;
    constructor(kind: string, valid: RegExp, rule: string);
    set(name: string, value: V): this;
}
export {};
