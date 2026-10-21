export type Off = () => void;

// Which scope a binding addresses. `row` is `./` (depth 0) or `../`×depth;
// `wrapper` is `//id/…`; `reserved` is any non-dwrl protocol (inert).
export type Scope = 'lexical' | 'row' | 'root' | 'wrapper' | 'reserved';

export type pURL = {
    scope:    Scope;
    depth:    number;
    path:     string;
    // `path` is a slash-joined identifier path the resolver can look up. False
    // for empty or non-identifier paths, and for bare names the URL parser
    // normalized (`a/../b`).
    bare:     boolean;
    params:   URLSearchParams;
    host:     string;
    protocol: string;
};

const DWRL_BASE = 'dwrl://data-wrapper/';
const DWRL_PROTOCOL = 'dwrl:';
const BARE_PATH = /^[a-zA-Z_$][a-zA-Z0-9_$]*(?:\/[a-zA-Z_$][a-zA-Z0-9_$]*)*$/;

const scopeOf = (raw: string, protocol: string, depth: number, rel: boolean): Scope =>
    protocol !== DWRL_PROTOCOL ? 'reserved'
    : raw.startsWith('//')     ? 'wrapper'
    : raw.startsWith('/')      ? 'root'
    : depth > 0 || rel         ? 'row'
    : 'lexical';

export const pURL = (raw: string): pURL => {
    let depth = 0;
    let input = raw;
    while (input.startsWith('../')) {
        depth += 1;
        input = input.slice(3);
    }

    let rel  = input.startsWith('./');
    const url = new URL(input.slice(rel ? 1 : 0), DWRL_BASE);
    let path  = url.pathname.startsWith('/') ? url.pathname.slice(1) : url.pathname;
    if (path.startsWith('./')) { rel = true; path = path.slice(2); }
    const scope = scopeOf(raw, url.protocol, depth, rel);
    // A lexical name must also be bare as written: the URL parser would turn
    // `a/../b` into `b`.
    const bare  = BARE_PATH.test(path)
        && (scope !== 'lexical' || BARE_PATH.test(raw.split(/[?#]/, 1)[0]));
    return { scope, depth, path, bare, params: url.searchParams, host: url.hostname, protocol: url.protocol };
};

export const firstPathSegment = (path: string): string =>
    path.split('/')[0] ?? '';

export const restPath = (path: string): string => {
    const i = path.indexOf('/');
    return i === -1 ? '' : path.slice(i + 1);
};

export const hasOwn = (obj: object, key: PropertyKey) =>
    Object.prototype.hasOwnProperty.call(obj, key);

export const readPath = (obj: unknown, path: string): unknown =>
    !path ? obj : path.split('/').reduce<unknown>(
        (acc, k) => acc == null ? undefined : (acc as Record<string, unknown>)[k],
        obj,
    );

type Ctx = Element | Document | DocumentFragment;

export const q = (s: string, ctx: Ctx = document) => [...ctx.querySelectorAll(s)];

export const emit = (name: string, detail?: unknown, ctx: Ctx = document) =>
    ctx.dispatchEvent(new CustomEvent(name, { bubbles: true, detail }));

export const on = (name: string, cb: EventListener, ctx: Ctx = document): Off => {
    ctx.addEventListener(name, cb);
    return () => ctx.removeEventListener(name, cb);
};

// A registry is a Map whose `set` refuses what can never work, the way
// `customElements.define` does: a name no binding can reach, or one already
// taken. To replace an entry on purpose, `delete` it first.
export class Registry<V> extends Map<string, V> {
    private readonly kind:  string;
    private readonly valid: RegExp;
    private readonly rule:  string;

    constructor(kind: string, valid: RegExp, rule: string) {
        super();
        this.kind  = kind;
        this.valid = valid;
        this.rule  = rule;
    }

    override set(name: string, value: V): this {
        if (!this.valid.test(name))
            throw new Error(`data-wrapper: ${this.kind} name "${name}" can never match: ${this.rule}`);
        if (this.has(name))
            throw new Error(`data-wrapper: ${this.kind} "${name}" is already registered; delete it first to replace it`);
        return super.set(name, value);
    }
}
