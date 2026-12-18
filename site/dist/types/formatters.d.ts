export type Formatter = (value: unknown, arg?: unknown) => unknown;
export declare const unknownParam: (k: string, attr: Attr) => never;
export declare const formatter: (params: URLSearchParams, consumed: readonly string[], attr: Attr) => (value: unknown) => unknown;
export declare const DW_FORMATTERS: Map<string, Formatter>;
