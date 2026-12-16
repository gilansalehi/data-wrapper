// `$` writes: how a value reaches an element. Matches a property
// case-insensitively, else sets the attribute; enforces the security sinks
// (raw HTML, `on*` handlers, URL schemes).
import type { Sub } from './reactivity.ts';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

// HTML folds custom binding attribute names to lowercase. Restore the spelling
// of case-sensitive SVG attributes that the HTML parser normally adjusts.
const SVG_CASED_ATTRIBUTES = new Map([
    'attributeName', 'attributeType', 'baseFrequency', 'baseProfile',
    'calcMode', 'clipPathUnits', 'diffuseConstant', 'edgeMode', 'filterUnits',
    'glyphRef', 'gradientTransform', 'gradientUnits', 'kernelMatrix',
    'kernelUnitLength', 'keyPoints', 'keySplines', 'keyTimes', 'lengthAdjust',
    'limitingConeAngle', 'markerHeight', 'markerUnits', 'markerWidth',
    'maskContentUnits', 'maskUnits', 'numOctaves', 'pathLength',
    'patternContentUnits', 'patternTransform', 'patternUnits', 'pointsAtX',
    'pointsAtY', 'pointsAtZ', 'preserveAlpha', 'preserveAspectRatio',
    'primitiveUnits', 'refX', 'refY', 'repeatCount', 'repeatDur',
    'requiredExtensions', 'requiredFeatures', 'specularConstant',
    'specularExponent', 'spreadMethod', 'startOffset', 'stdDeviation',
    'stitchTiles', 'surfaceScale', 'systemLanguage', 'tableValues',
    'targetX', 'targetY', 'textLength', 'viewBox', 'viewTarget',
    'xChannelSelector', 'yChannelSelector', 'zoomAndPan',
].map(name => [name.toLowerCase(), name]));

// Names the parser hands us (always lowercase) that write a differently named
// property. `$unsafeHTML` is the opt-in for raw HTML — `unsafe` is in the
// name, so the dev has said the word; bare `$innerHTML`/`$outerHTML` throw.
const PROP_ALIASES: Record<string, string> = {
    text:       'textContent',
    unsafehtml: 'innerHTML',
};

// URL-bearing attributes where a `javascript:`/`vbscript:` value is code
// execution. Bindings carry runtime values from data, so we neutralize the value
// at write time rather than trusting the author.
const URL_ATTRS = new Set([
    'href',
    'src',
    'action',
    'formaction',
    'data',
    'ping',
    'poster',
    'background',
]);
// A browser's URL parser ignores ASCII whitespace and C0 control characters, so
// `java\tscript:` still resolves to the javascript: scheme. Strip those from a
// copy before reading the scheme; the original value is what we store or drop.
const CONTROL_CHARS = /[\u0000-\u0020]+/g;
// Bound URL values pass an allowlist, not a blocklist: a value with a scheme
// is written only if that scheme is affirmatively allowed for the attribute.
// Schemeless values (relative paths, //host, ?query, #fragment) always pass.
// `href` adds the link schemes; `src`/`poster` add the media-embedding ones —
// which means a data: iframe src slips through the attr-name check (opaque
// origin, so no parent access; accepted and documented). Anything else can be
// authored statically — the guard covers bound values only.
const URL_SCHEME = /^[a-z][a-z0-9+.-]*(?=:)/i;
const URL_SCHEMES_COMMON = new Set(['http', 'https']);
const URL_SCHEMES_EXTRA: Record<string, ReadonlySet<string>> = {
    href:   new Set(['mailto', 'tel']),
    src:    new Set(['data', 'blob']),
    poster: new Set(['data', 'blob']),
};

const isAllowedUrl = (prop: string, val: unknown): boolean => {
    const scheme = String(val).replace(CONTROL_CHARS, '').match(URL_SCHEME)?.[0].toLowerCase();
    if (!scheme) return true;
    return URL_SCHEMES_COMMON.has(scheme) || (URL_SCHEMES_EXTRA[prop]?.has(scheme) ?? false);
};

// The parser lowercases attribute names, so `$ariaLabel` arrives as
// `arialabel`. `$` matches it case-insensitively against the element's
// writable properties (`ariaLabel`, `tabIndex`, `readOnly`) and writes the
// property; with no match it sets the attribute. Methods never match.
const writable = (d: PropertyDescriptor) =>
    !!d.set || (!!d.writable && typeof d.value !== 'function');

const propIndex = new WeakMap<object, Map<string, string>>();

const indexProps = (obj: object, index: Map<string, string>) => {
    for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(obj)))
        if (writable(d) && !index.has(k.toLowerCase())) index.set(k.toLowerCase(), k);
};

const propertyFor = (el: Element, name: string): string | null => {
    const own = new Map<string, string>();
    indexProps(el, own);
    const proto = Object.getPrototypeOf(el);
    let index = propIndex.get(proto);
    if (!index) {
        index = new Map();
        for (let o = proto; o; o = Object.getPrototypeOf(o)) indexProps(o, index);
        propIndex.set(proto, index);
    }
    const key = name.toLowerCase();
    return own.get(key) ?? index.get(key) ?? null;
};

const setter = (el: Element, name: string): Sub => {
    const prop    = propertyFor(el, name);
    const urlProp = name.toLowerCase();
    return val => {
        if (URL_ATTRS.has(urlProp) && !isAllowedUrl(urlProp, val)) {
            console.warn(`data-wrapper: blocked disallowed URL scheme in ${name}="${String(val)}"`);
            return;
        }
        if (prop) (el as unknown as Record<string, unknown>)[prop] = prop === 'textContent' ? String(val ?? '') : val;
        else el.setAttribute(name, String(val));
    };
};

export const bind = (el: Element, prop: string): Sub => {
    const lower = prop.toLowerCase();
    // Raw-HTML sinks with a safe twin (`$text`) throw so they can't be reached by
    // accident; raw HTML needs the explicit `$unsafeHTML` opt-in. `srcdoc` is the
    // one HTML sink we let through — it has no safe alternative and naming it is
    // itself the opt-in (documented on the security info page).
    if (lower === 'innerhtml' || lower === 'outerhtml') {
        throw new Error(
            `$${prop} is blocked: binding raw HTML is an XSS risk. Use $text for ` +
            `safe text, or $unsafeHTML to opt into raw HTML when you trust the value.`
        );
    }
    // Event handlers are the `@event` interface, never a `$` binding. Blocking
    // `$on*` closes the event-handler sink class and points to the one right way.
    if (lower.length > 2 && lower.startsWith('on')) {
        throw new Error(
            `$${prop} is blocked: bind events with @${lower.slice(2)} (the @event ` +
            `interface), not a $ property binding.`
        );
    }
    if (el.namespaceURI === SVG_NAMESPACE) {
        if (lower === 'xlink:href') {
            throw new Error('$xlink:href is not supported; use $href for SVG links');
        }
        if (lower === 'class') {
            const base = el.getAttribute('class') ?? '';
            return v => { if (v != null) el.setAttribute('class', (base + ' ' + String(v)).replace(/\s+/g, ' ').trim()); };
        }
        if (lower === 'text' || lower === 'unsafehtml') return setter(el, PROP_ALIASES[lower]);
        const name = SVG_CASED_ATTRIBUTES.get(lower) ?? prop;
        return value => {
            if (URL_ATTRS.has(lower) && !isAllowedUrl(lower, value)) {
                console.warn(`data-wrapper: blocked disallowed URL scheme in ${name}="${String(value)}"`);
                return;
            }
            el.setAttribute(name, String(value));
        };
    }
    if (prop === 'class') {
        const base = el.className;
        const set  = setter(el, 'className');
        return v => { if (v == null) return;
            set((base + ' ' + String(v)).replace(/\s+/g, ' ').trim());
        };
    }
    return setter(el, PROP_ALIASES[lower] || prop);
};
