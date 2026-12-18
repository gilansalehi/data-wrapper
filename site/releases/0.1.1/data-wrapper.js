// src/lib/bind.ts
var SVG_NAMESPACE = "http://www.w3.org/2000/svg";
var SVG_CASED_ATTRIBUTES = new Map([
  "attributeName",
  "attributeType",
  "baseFrequency",
  "baseProfile",
  "calcMode",
  "clipPathUnits",
  "diffuseConstant",
  "edgeMode",
  "filterUnits",
  "glyphRef",
  "gradientTransform",
  "gradientUnits",
  "kernelMatrix",
  "kernelUnitLength",
  "keyPoints",
  "keySplines",
  "keyTimes",
  "lengthAdjust",
  "limitingConeAngle",
  "markerHeight",
  "markerUnits",
  "markerWidth",
  "maskContentUnits",
  "maskUnits",
  "numOctaves",
  "pathLength",
  "patternContentUnits",
  "patternTransform",
  "patternUnits",
  "pointsAtX",
  "pointsAtY",
  "pointsAtZ",
  "preserveAlpha",
  "preserveAspectRatio",
  "primitiveUnits",
  "refX",
  "refY",
  "repeatCount",
  "repeatDur",
  "requiredExtensions",
  "requiredFeatures",
  "specularConstant",
  "specularExponent",
  "spreadMethod",
  "startOffset",
  "stdDeviation",
  "stitchTiles",
  "surfaceScale",
  "systemLanguage",
  "tableValues",
  "targetX",
  "targetY",
  "textLength",
  "viewBox",
  "viewTarget",
  "xChannelSelector",
  "yChannelSelector",
  "zoomAndPan"
].map((name) => [name.toLowerCase(), name]));
var PROP_ALIASES = {
  text: "textContent",
  unsafehtml: "innerHTML"
};
var URL_ATTRS = new Set([
  "href",
  "src",
  "action",
  "formaction",
  "data",
  "ping",
  "poster",
  "background"
]);
var CONTROL_CHARS = /[\u0000-\u0020]+/g;
var URL_SCHEME = /^[a-z][a-z0-9+.-]*(?=:)/i;
var URL_SCHEMES_COMMON = new Set(["http", "https"]);
var URL_SCHEMES_EXTRA = {
  href: new Set(["mailto", "tel"]),
  src: new Set(["data", "blob"]),
  poster: new Set(["data", "blob"])
};
var isAllowedUrl = (prop, val) => {
  const scheme = String(val).replace(CONTROL_CHARS, "").match(URL_SCHEME)?.[0].toLowerCase();
  if (!scheme)
    return true;
  return URL_SCHEMES_COMMON.has(scheme) || (URL_SCHEMES_EXTRA[prop]?.has(scheme) ?? false);
};
var writable = (d) => !!d.set || !!d.writable && typeof d.value !== "function";
var propIndex = new WeakMap;
var indexProps = (obj, index) => {
  for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(obj)))
    if (writable(d) && !index.has(k.toLowerCase()))
      index.set(k.toLowerCase(), k);
};
var propertyFor = (el, name) => {
  const own = new Map;
  indexProps(el, own);
  const proto = Object.getPrototypeOf(el);
  let index = propIndex.get(proto);
  if (!index) {
    index = new Map;
    for (let o = proto;o; o = Object.getPrototypeOf(o))
      indexProps(o, index);
    propIndex.set(proto, index);
  }
  const key = name.toLowerCase();
  return own.get(key) ?? index.get(key) ?? null;
};
var setter = (el, name) => {
  const prop = propertyFor(el, name);
  const urlProp = name.toLowerCase();
  return (val) => {
    if (URL_ATTRS.has(urlProp) && !isAllowedUrl(urlProp, val)) {
      console.warn(`data-wrapper: blocked disallowed URL scheme in ${name}="${String(val)}"`);
      return;
    }
    if (prop)
      el[prop] = prop === "textContent" ? String(val ?? "") : val;
    else
      el.setAttribute(name, String(val));
  };
};
var bind = (el, prop) => {
  const lower = prop.toLowerCase();
  if (lower === "innerhtml" || lower === "outerhtml") {
    throw new Error(`$${prop} is blocked: binding raw HTML is an XSS risk. Use $text for ` + `safe text, or $unsafeHTML to opt into raw HTML when you trust the value.`);
  }
  if (lower.length > 2 && lower.startsWith("on")) {
    throw new Error(`$${prop} is blocked: bind events with @${lower.slice(2)} (the @event ` + `interface), not a $ property binding.`);
  }
  if (el.namespaceURI === SVG_NAMESPACE) {
    if (lower === "xlink:href") {
      throw new Error("$xlink:href is not supported; use $href for SVG links");
    }
    if (lower === "class") {
      const base = el.getAttribute("class") ?? "";
      return (v) => {
        if (v != null)
          el.setAttribute("class", (base + " " + String(v)).replace(/\s+/g, " ").trim());
      };
    }
    if (lower === "text" || lower === "unsafehtml")
      return setter(el, PROP_ALIASES[lower]);
    const name = SVG_CASED_ATTRIBUTES.get(lower) ?? prop;
    return (value) => {
      if (URL_ATTRS.has(lower) && !isAllowedUrl(lower, value)) {
        console.warn(`data-wrapper: blocked disallowed URL scheme in ${name}="${String(value)}"`);
        return;
      }
      el.setAttribute(name, String(value));
    };
  }
  if (prop === "class") {
    const base = el.className;
    const set = setter(el, "className");
    return (v) => {
      if (v == null)
        return;
      set((base + " " + String(v)).replace(/\s+/g, " ").trim());
    };
  }
  return setter(el, PROP_ALIASES[lower] || prop);
};

// src/lib/directives.ts
var templateBody = (el, cleanup) => {
  if (el.namespaceURI !== "http://www.w3.org/2000/svg")
    return el.content;
  const body = el.ownerDocument.createDocumentFragment();
  while (el.firstChild)
    body.append(el.firstChild);
  cleanup(() => el.append(body));
  return body;
};
var firstElement = (body) => body.cloneNode(true).firstElementChild;
var requireSingleRoot = (body, directive) => {
  const invalidText = [...body.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && !!node.textContent?.trim());
  if (body.childElementCount !== 1 || invalidText) {
    throw new Error(`data-wrapper: ${directive} template must contain exactly one root element (whitespace and comments are allowed)`);
  }
};
var mount = (block, anchor, nodes, wake) => {
  for (const node of nodes)
    anchor.parentNode?.insertBefore(node, anchor);
  block.cleanup(() => {
    for (const node of nodes)
      node.remove();
  });
  for (const node of nodes)
    if (node instanceof Element)
      wake(node, block.ctx);
  return block;
};
var listDirective = ({ el, params, row, wake, cleanup }) => {
  const tpl = el;
  const container = tpl.parentElement;
  if (!container)
    return () => {};
  const body = templateBody(tpl, cleanup);
  requireSingleRoot(body, tpl.hasAttribute("*for") ? "*for" : "*list");
  const rows = new Map;
  const keyProp = params.get("key") || "id";
  let previousKeys = [];
  const duplicateSlots = new Map;
  let warnedKeys = new Set;
  return (value) => {
    const items = Array.isArray(value) ? value : [];
    const keyed = items.map((item) => ({ item, id: item[keyProp] ?? JSON.stringify(item) }));
    let active = new Set(keyed.map(({ id }) => id));
    const fresh = [];
    if (active.size !== keyed.length) {
      const seen = new Map;
      const explicit = new Set;
      const warnings = new Set;
      for (const entry of keyed) {
        const original = entry.id;
        if (entry.item[keyProp] != null) {
          if (explicit.has(original))
            warnings.add(original);
          explicit.add(original);
        }
        const occurrence = seen.get(original) ?? 0;
        seen.set(original, occurrence + 1);
        if (occurrence === 0)
          continue;
        let slots = duplicateSlots.get(original);
        if (!slots)
          duplicateSlots.set(original, slots = []);
        entry.id = slots[occurrence - 1] ??= Symbol("duplicate list item");
      }
      for (const key of warnings) {
        if (!warnedKeys.has(key))
          console.warn("data-wrapper: duplicate list key", key, `(${keyProp}); rows match by occurrence`);
      }
      warnedKeys = warnings;
      for (const key of duplicateSlots.keys())
        if ((seen.get(key) ?? 0) < 2)
          duplicateSlots.delete(key);
      active = new Set(keyed.map(({ id }) => id));
    } else {
      duplicateSlots.clear();
      warnedKeys.clear();
    }
    for (const [id, r] of rows) {
      if (active.has(id))
        continue;
      r.owner.dispose();
      rows.delete(id);
    }
    if (keyed.length === previousKeys.length && active.size === keyed.length) {
      let first = -1, second = -1, differences = 0;
      for (let i = 0;i < keyed.length; i++) {
        if (Object.is(keyed[i].id, previousKeys[i]))
          continue;
        if (++differences === 1)
          first = i;
        else if (differences === 2)
          second = i;
        else
          break;
      }
      if (differences === 2 && Object.is(keyed[first].id, previousKeys[second]) && Object.is(keyed[second].id, previousKeys[first])) {
        const a = rows.get(previousKeys[first])?.node;
        const b = rows.get(previousKeys[second])?.node;
        if (a?.parentNode === container && b?.parentNode === container) {
          const afterB = b.nextSibling;
          container.insertBefore(b, a);
          if (a.nextSibling !== afterB)
            container.insertBefore(a, afterB);
        }
      }
    }
    let cursor = tpl.nextSibling;
    for (const { item, id } of keyed) {
      let r = rows.get(id);
      if (!r) {
        const node = firstElement(body);
        const owner = row(item);
        owner.cleanup(() => node.remove());
        r = { node, owner };
        rows.set(id, r);
        fresh.push(r);
      } else {
        r.owner.update(item);
      }
      if (r.node.parentNode !== container || r.node !== cursor && r.node.nextSibling !== cursor)
        container.insertBefore(r.node, cursor);
      cursor = r.node.nextSibling;
    }
    for (const r of fresh)
      wake(r.node, r.owner.ctx);
    previousKeys = keyed.map(({ id }) => id);
  };
};
listDirective.params = ["key"];
listDirective.alias = true;
var ifDirective = ({ el, block, wake, cleanup }) => {
  const tpl = el;
  const body = templateBody(tpl, cleanup);
  requireSingleRoot(body, "*if");
  const anchor = el.ownerDocument.createComment("dw-if");
  tpl.replaceWith(anchor);
  if (tpl.namespaceURI === "http://www.w3.org/2000/svg")
    cleanup(() => anchor.replaceWith(tpl));
  let live = null;
  return (value) => {
    if (value && !live) {
      const node = firstElement(body);
      if (node)
        live = mount(block(), anchor, [node], wake);
    } else if (!value && live) {
      live.dispose();
      live = null;
    }
  };
};
var isChildNode = (value) => value instanceof Node && ("remove" in value);
var isNodeList = (value) => Array.isArray(value) && value.every(isChildNode);
var outletNodes = (value, tpl) => {
  const src = typeof value === "string" ? value.trim() : "";
  if (src) {
    const child = document.createElement("data-wrapper");
    child.setAttribute("src", src);
    return [child];
  }
  const projected = isChildNode(value) ? [value] : isNodeList(value) && value.length ? [...value] : null;
  if (!projected)
    return [...tpl.content.cloneNode(true).childNodes];
  for (const node of projected)
    if (node instanceof Element)
      node.removeAttribute("slot");
  return projected;
};
var srcDirective = ({ el, block, wake }) => {
  const tpl = el;
  const anchor = document.createComment("dw-src");
  tpl.replaceWith(anchor);
  let live = null;
  return (value) => {
    live?.dispose();
    live = mount(block(), anchor, outletNodes(value, tpl), wake);
  };
};

// src/lib/utils.ts
var DWRL_BASE = "dwrl://data-wrapper/";
var DWRL_PROTOCOL = "dwrl:";
var BARE_PATH = /^[a-zA-Z_$][a-zA-Z0-9_$]*(?:\/[a-zA-Z_$][a-zA-Z0-9_$]*)*$/;
var scopeOf = (raw, protocol, depth, rel) => protocol !== DWRL_PROTOCOL ? "reserved" : raw.startsWith("//") ? "wrapper" : raw.startsWith("/") ? "root" : depth > 0 || rel ? "row" : "lexical";
var pURL = (raw) => {
  let depth = 0;
  let input = raw;
  while (input.startsWith("../")) {
    depth += 1;
    input = input.slice(3);
  }
  let rel = input.startsWith("./");
  const url = new URL(input.slice(rel ? 1 : 0), DWRL_BASE);
  let path = url.pathname.startsWith("/") ? url.pathname.slice(1) : url.pathname;
  if (path.startsWith("./")) {
    rel = true;
    path = path.slice(2);
  }
  const scope = scopeOf(raw, url.protocol, depth, rel);
  const bare = BARE_PATH.test(path) && (scope !== "lexical" || BARE_PATH.test(raw.split(/[?#]/, 1)[0]));
  return { scope, depth, path, bare, params: url.searchParams, host: url.hostname, protocol: url.protocol };
};
var firstPathSegment = (path) => path.split("/")[0] ?? "";
var restPath = (path) => {
  const i = path.indexOf("/");
  return i === -1 ? "" : path.slice(i + 1);
};
var hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
var readPath = (obj, path) => !path ? obj : path.split("/").reduce((acc, k) => acc == null ? undefined : acc[k], obj);
var q = (s, ctx = document) => [...ctx.querySelectorAll(s)];
var emit = (name, detail, ctx = document) => ctx.dispatchEvent(new CustomEvent(name, { bubbles: true, detail }));
var on = (name, cb, ctx = document) => {
  ctx.addEventListener(name, cb);
  return () => ctx.removeEventListener(name, cb);
};

class Registry extends Map {
  kind;
  valid;
  rule;
  constructor(kind, valid, rule) {
    super();
    this.kind = kind;
    this.valid = valid;
    this.rule = rule;
  }
  set(name, value) {
    if (!this.valid.test(name))
      throw new Error(`data-wrapper: ${this.kind} name "${name}" can never match: ${this.rule}`);
    if (this.has(name))
      throw new Error(`data-wrapper: ${this.kind} "${name}" is already registered; delete it first to replace it`);
    return super.set(name, value);
  }
}

// src/lib/formatters.ts
var unknownParam = (k, attr) => {
  throw new Error(`data-wrapper: unknown param "?${k}" in ${attr.name}="${attr.value}"`);
};
var formatter = (params, consumed, attr) => {
  const steps = [];
  for (const [k, v] of params) {
    if (consumed.includes(k))
      continue;
    const fn = DW_FORMATTERS.get(k) ?? unknownParam(k, attr);
    steps.push((x) => fn(x, v));
  }
  return (value) => steps.reduce((v, step) => step(v), value);
};
var text = (value) => value == null ? "" : String(value);
var numberValue = (value) => {
  if (value == null || value === "")
    return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
var dateValue = (value) => {
  if (value == null || value === "")
    return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};
var fixedDigits = (arg, fallback = 2) => {
  const n = Number.parseInt(String(arg ?? ""), 10);
  return Number.isFinite(n) ? Math.max(0, Math.min(20, n)) : fallback;
};
var boolLabel = (value, arg, yes, no) => {
  const labels = arg == null || arg === "" ? [yes, no] : String(arg).split(":");
  return value ? labels[0] : labels[1] ?? "";
};
var caseText = (value, arg) => {
  const s = text(value);
  switch (String(arg ?? "").toLowerCase()) {
    case "upper":
      return s.toUpperCase();
    case "lower":
      return s.toLowerCase();
    case "title":
      return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    case "sentence":
      return s ? s[0].toUpperCase() + s.slice(1) : s;
    default:
      return s;
  }
};
var truncateText = (value, arg) => {
  const s = text(value);
  const n = Number.parseInt(String(arg ?? ""), 10);
  if (!Number.isFinite(n) || n <= 0 || s.length <= n)
    return s;
  return n <= 3 ? s.slice(0, n) : `${s.slice(0, n - 3)}...`;
};
var countValue = (value, arg) => {
  if (value == null)
    return 0;
  if (arg === "words")
    return text(value).trim().split(/\s+/).filter(Boolean).length;
  if (arg === "chars")
    return text(value).length;
  return typeof value.length === "number" ? value.length : 0;
};
var sortValue = (value, arg) => {
  if (!Array.isArray(value))
    return value;
  let key = String(arg ?? "").trim();
  let desc = false;
  if (key.startsWith("-")) {
    desc = true;
    key = key.slice(1);
  }
  const colon = key.indexOf(":");
  if (colon !== -1) {
    desc = key.slice(colon + 1).toLowerCase() === "desc";
    key = key.slice(0, colon);
  }
  const read = (item) => key ? readPath(item, key) : item;
  return [...value].sort((a, b) => {
    const av = read(a);
    const bv = read(b);
    if (av == null && bv == null)
      return 0;
    if (av == null)
      return 1;
    if (bv == null)
      return -1;
    const order = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: "base" });
    return desc ? -order : order;
  });
};
var uniqueValue = (value, arg) => {
  if (!Array.isArray(value))
    return value;
  const key = String(arg ?? "");
  const seen = new Set;
  return value.filter((item) => {
    const id = key ? readPath(item, key) : item;
    if (seen.has(id))
      return false;
    seen.add(id);
    return true;
  });
};
var DW_FORMATTERS = new Registry("formatter", /^[^\s&=?#/]+$/, "query-param keys cannot contain whitespace, &, =, ?, #, or /");
for (const [name, fn] of [
  ["bool", (v, arg) => boolLabel(v, arg, "true", "false")],
  ["default", (v, arg) => v == null || v === "" ? text(arg) : v],
  ["case", caseText],
  ["trim", (v) => text(v).trim()],
  ["truncate", truncateText],
  ["count", countValue],
  ["join", (v, arg) => Array.isArray(v) ? v.join(arg === "" || arg == null ? ", " : String(arg)) : text(v)],
  ["sort", sortValue],
  ["unique", uniqueValue],
  ["number", (v) => {
    const n = numberValue(v);
    return n == null ? "" : new Intl.NumberFormat("en-US").format(n);
  }],
  ["fixed", (v, arg) => {
    const n = numberValue(v);
    return n == null ? "" : n.toFixed(fixedDigits(arg));
  }],
  ["percent", (v, arg) => {
    const n = numberValue(v);
    return n == null ? "" : new Intl.NumberFormat("en-US", {
      style: "percent",
      maximumFractionDigits: fixedDigits(arg, 0)
    }).format(n);
  }],
  ["currency", (v, arg) => {
    const n = numberValue(v);
    if (n == null)
      return "";
    try {
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: String(arg || "USD").toUpperCase()
      }).format(n);
    } catch {
      return "";
    }
  }],
  ["date", (v) => dateValue(v)?.toLocaleDateString("en-US") ?? ""],
  ["time", (v) => dateValue(v)?.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) ?? ""],
  ["datetime", (v) => dateValue(v)?.toLocaleString("en-US") ?? ""],
  ["json", (v) => {
    try {
      return JSON.stringify(v) ?? "";
    } catch {
      return text(v);
    }
  }]
])
  DW_FORMATTERS.set(name, fn);

// src/lib/reactivity.ts
class Cells {
  static live = new Set;
  cells = new Map;
  reader;
  flushing = false;
  pending = false;
  constructor(reader) {
    this.reader = reader;
  }
  subscribe(name, sub) {
    let cell = this.cells.get(name);
    if (!cell) {
      const read = this.reader(name);
      cell = { read, value: read(), subs: [] };
      this.cells.set(name, cell);
      Cells.live.add(this);
      if (this.flushing)
        this.pending = true;
    }
    const c = cell;
    c.subs.push(sub);
    sub(c.value);
    return () => {
      const i = c.subs.indexOf(sub);
      if (i !== -1)
        c.subs.splice(i, 1);
      if (c.subs.length || this.cells.get(name) !== c)
        return;
      this.cells.delete(name);
      if (!this.cells.size)
        Cells.live.delete(this);
    };
  }
  flush() {
    if (this.flushing) {
      this.pending = true;
      return;
    }
    this.flushing = true;
    try {
      do {
        this.pending = false;
        for (const [name, cell] of [...this.cells]) {
          if (this.cells.get(name) !== cell)
            continue;
          const value = cell.read();
          if (Object.is(value, cell.value))
            continue;
          cell.value = value;
          for (const sub of [...cell.subs])
            sub(value);
        }
      } while (this.pending);
    } finally {
      this.flushing = false;
    }
  }
  clear() {
    Cells.live.delete(this);
    this.cells.clear();
  }
}

class Scope {
  item;
  lookup;
  cells = new Cells((name) => () => this.value(name));
  constructor(lookup) {
    this.lookup = lookup;
    this.item = lookup.item;
  }
  source(name, lexical = false) {
    const key = firstPathSegment(name);
    const { has, lexical: sees = has } = this.lookup;
    if (!(lexical ? sees(key) : has(key)))
      return null;
    return {
      read: () => this.value(name),
      ref: () => this.ref(name),
      subscribe: (cb) => this.cells.subscribe(name, cb)
    };
  }
  flush() {
    this.cells.flush();
  }
  destroy() {
    this.cells.clear();
  }
  value(name) {
    const v = this.lookup.get(firstPathSegment(name));
    const base = typeof v === "function" ? v() : v;
    return readPath(base, restPath(name));
  }
  ref(name) {
    const rest = restPath(name);
    return rest ? readPath(this.value(firstPathSegment(name)), rest) : this.lookup.get(name);
  }
}
var flush = () => {
  for (const cells of Cells.live)
    cells.flush();
};
var _scheduled = false;
var _scheduleFlush = () => {
  if (_scheduled)
    return;
  _scheduled = true;
  queueMicrotask(() => {
    _scheduled = false;
    flush();
  });
};
var ACTION = Symbol("dw:action");
var isAction = (value) => typeof value === "function" && !!value[ACTION];
function action(input) {
  if (typeof input === "function") {
    if (input[ACTION])
      return input;
    const wrapped = (...args) => {
      let result;
      try {
        result = input(...args);
      } finally {
        _scheduleFlush();
      }
      if (result instanceof Promise)
        result.finally(_scheduleFlush).catch(() => {});
      return result;
    };
    wrapped[ACTION] = true;
    return wrapped;
  }
  if (input && typeof input === "object") {
    const out = {};
    for (const k of Object.keys(input))
      out[k] = action(input[k]);
    return out;
  }
  throw new TypeError("action() expects a function or an object of functions");
}

// src/lib/engine.ts
var rootContext = (wrapper) => ({ wrapper, scope: wrapper._component ?? null, parent: null, unsubs: wrapper._unsubs });
var own = (ctx, off) => {
  ctx.unsubs.push(off);
};
var unwire = (offs) => {
  for (const off of offs.splice(0))
    off();
};
var ownerOf = (parent, scope) => {
  const ctx = { wrapper: parent.wrapper, scope, parent, unsubs: [] };
  const dispose = () => {
    const i = parent.unsubs.indexOf(dispose);
    if (i !== -1)
      parent.unsubs.splice(i, 1);
    unwire(ctx.unsubs);
  };
  parent.unsubs.push(dispose);
  return { ctx, cleanup: (off) => own(ctx, off), dispose };
};
var rowScopeAt = (ctx, depth) => {
  for (let c = ctx;c; c = c.parent) {
    if (!c.scope?.item)
      continue;
    if (depth === 0)
      return c.scope;
    depth -= 1;
  }
  return null;
};
var rootScope = (ctx) => {
  let root = ctx;
  while (root.parent)
    root = root.parent;
  return root.scope;
};
var nearestItem = (ctx) => rowScopeAt(ctx, 0)?.item?.();
var rowOwnerOf = (parent, item, alias) => {
  let current = item;
  const scope = new Scope({
    has: (key) => key === alias || hasOwn(current, key),
    get: (key) => key === alias ? current : current[key],
    item: () => current,
    lexical: alias ? (key) => key === alias : undefined
  });
  return {
    ...ownerOf(parent, scope),
    update: (next) => {
      current = next;
      scope.flush();
    }
  };
};
var resolve = (ctx, address) => {
  const { scope, depth, path, bare, host } = address;
  if (!bare)
    return null;
  switch (scope) {
    case "wrapper": {
      const target = ctx.wrapper.ownerDocument.getElementById(host);
      if (!target?.matches("data-wrapper"))
        return null;
      return target._component?.source(path) ?? null;
    }
    case "root":
      return rootScope(ctx)?.source(path) ?? null;
    case "row":
      return rowScopeAt(ctx, depth)?.source(path) ?? null;
    case "reserved":
      return null;
    case "lexical":
      for (let c = ctx;c; c = c.parent) {
        const source = c.scope?.source(path, true);
        if (source)
          return source;
      }
      return null;
  }
};
var staticSource = (value) => ({
  read: () => value,
  ref: () => value,
  subscribe: (cb) => {
    cb(value);
    return () => {};
  }
});
var resolveValue = (ctx, address, raw) => {
  const source = resolve(ctx, address);
  if (source)
    return source;
  console.warn(`data-wrapper: unresolved binding "${raw}"`);
  const { scope, bare, path } = address;
  return bare && (scope === "lexical" || scope === "row") ? staticSource(path) : null;
};
var EVENT_MODIFIERS = ["prevent", "stop", "immediate"];
var wireEvent = (el, attr, address, ctx) => {
  const { path, params } = address;
  const type = attr.name.slice(1);
  const raw = attr.value;
  if (!path)
    return;
  for (const k of params.keys())
    if (!EVENT_MODIFIERS.includes(k))
      unknownParam(k, attr);
  const source = resolve(ctx, address);
  const handler = () => {
    const fn = source?.ref();
    return typeof fn === "function" ? fn : null;
  };
  if (!handler()) {
    const why = source ? "is not a function" : "matches no action";
    console.warn(`data-wrapper: @${type}="${raw}" ${why}; dispatching the "${path}" event only`);
  }
  let dispatching = false;
  own(ctx, on(type, (e) => {
    if (dispatching)
      return;
    if (params.has("prevent"))
      e.preventDefault();
    if (params.has("stop"))
      e.stopPropagation();
    if (params.has("immediate"))
      e.stopImmediatePropagation();
    const detail = { originalEvent: e, path, item: nearestItem(ctx) };
    const ev = new CustomEvent(path, { bubbles: true, cancelable: true, detail });
    let allowed;
    dispatching = true;
    try {
      allowed = el.dispatchEvent(ev);
    } finally {
      dispatching = false;
    }
    const fn = allowed ? handler() : null;
    if (fn)
      action(fn)(ev);
  }, el));
};
var refuseAction = (source, attr) => {
  if (!isAction(source.ref()))
    return;
  throw new Error(`data-wrapper: ${attr.name}="${attr.value}" reads an action as a value; ` + `bind actions with @event (e.g. @click="${attr.value}")`);
};
var FOR_OF = /^\s*([a-zA-Z_$][\w$]*)\s+of\s+(\S+)\s*$/;
var wire = (el, attr, ctx, load) => {
  const { name, value } = attr;
  const token = name[0];
  const prop = name.slice(1);
  const forOf = token === "*" ? FOR_OF.exec(value) : null;
  const alias = forOf?.[1];
  const address = pURL(forOf ? forOf[2] : value);
  if (address.scope === "reserved")
    return;
  if (token === "@")
    return wireEvent(el, attr, address, ctx);
  if (token === "$") {
    const format = formatter(address.params, [], attr);
    const source = resolveValue(ctx, address, value);
    if (!source)
      return;
    refuseAction(source, attr);
    const set = bind(el, prop);
    own(ctx, source.subscribe((v) => set(format(v))));
    return;
  }
  if (token === "*") {
    if (el.namespaceURI === "http://www.w3.org/2000/svg" && el.localName === "template" && prop === "src") {
      throw new Error(`data-wrapper: *${prop} on an SVG template is not supported yet`);
    }
    const handler = DW_DIRECTIVES.get(prop);
    if (!handler)
      throw new Error(`Unknown directive *${prop}`);
    if (alias && !handler.alias)
      throw new Error(`data-wrapper: *${prop}="${value}": *${prop} does not take "item of list"`);
    const format = formatter(address.params, handler.params ?? [], attr);
    const source = resolveValue(ctx, address, value);
    if (!source)
      return;
    refuseAction(source, attr);
    const updater = handler({
      ...address,
      ctx,
      el,
      wake: (node, nextCtx) => wake(node, nextCtx, load),
      cleanup: (off) => own(ctx, off),
      block: () => ownerOf(ctx, null),
      row: (item) => rowOwnerOf(ctx, item, alias)
    });
    own(ctx, source.subscribe((v) => updater(format(v))));
    return;
  }
};
var TOKENS = "@$*";
var LIVE = "_live";
var isSvgTemplate = (el) => el.namespaceURI === "http://www.w3.org/2000/svg" && el.localName === "template" && ["*for", "*list", "*if", "*src"].some((attr) => el.hasAttribute(attr));
var wakeNodes = (root) => {
  const nodes = [root];
  const visit = (node) => {
    for (const child of [...node.children]) {
      nodes.push(child);
      if (child.tagName === "DATA-WRAPPER")
        continue;
      if (isSvgTemplate(child))
        continue;
      visit(child);
    }
  };
  if (!isSvgTemplate(root))
    visit(root);
  return nodes;
};
var loadChildWrapper = (el, ctx, load) => {
  if (!load)
    return;
  const src = el.getAttribute("src");
  if (!src)
    return;
  const wrapper = el;
  if (wrapper._loadedSrc === src)
    return;
  Promise.resolve(load(wrapper, src, ctx)).catch((err) => {
    throw new Error(`<data-wrapper src="${src}"> failed to load`, { cause: err });
  });
};
var wake = (root, ctx, load) => {
  for (const el of wakeNodes(root)) {
    const isChildWrapper = el !== ctx.wrapper && el.tagName === "DATA-WRAPPER";
    if (el.hasAttribute(LIVE))
      continue;
    const attrs = [...el.attributes].filter((a) => TOKENS.includes(a.name[0]));
    if (attrs.length) {
      el.setAttribute(LIVE, "");
      for (const a of attrs)
        wire(el, a, ctx, load);
    }
    if (isChildWrapper)
      loadChildWrapper(el, ctx, load);
  }
};
var unwake = (wrapper) => {
  unwire(wrapper._unsubs);
  for (const el of wakeNodes(wrapper))
    el.removeAttribute(LIVE);
};
var DW_DIRECTIVES = new Registry("directive", /^[a-z][a-z0-9_.-]*$/, "attribute names are lowercase");
DW_DIRECTIVES.set("list", listDirective);
DW_DIRECTIVES.set("for", listDirective);
DW_DIRECTIVES.set("if", ifDirective);
DW_DIRECTIVES.set("src", srcDirective);

// src/lib/component.ts
class ComponentRuntime extends Scope {
  constructor(module, instance) {
    const inInstance = (key) => !!instance && hasOwn(instance, key);
    super({
      has: (key) => inInstance(key) || key !== "default" && hasOwn(module, key),
      get: (key) => inInstance(key) ? instance[key] : module[key]
    });
  }
}

// src/lib/element.ts
var componentModules = new Map;
var loadVersions = new WeakMap;
var nextLoadVersion = (wrapper) => {
  const version = (loadVersions.get(wrapper) ?? 0) + 1;
  loadVersions.set(wrapper, version);
  return version;
};
var shimPromise;
var viewSourceOrigin = document.location.origin;
var isTrustedViewSource = (url) => url.origin === viewSourceOrigin;
var canonicalViewURL = (url) => {
  const canonical = new URL(url);
  canonical.search = "";
  canonical.hash = "";
  return canonical.href;
};
var shimConfig = () => document.querySelector("script[data-shim-src]");
var shimSource = () => shimConfig()?.dataset.shimSrc;
var loadShim = () => {
  const global = globalThis;
  if (global.importShim)
    return Promise.resolve(global.importShim);
  if (shimPromise)
    return shimPromise;
  const config = shimConfig();
  const src = config?.dataset.shimSrc;
  if (!src)
    return Promise.reject(new Error("No data-shim-src configured"));
  shimPromise = new Promise((resolve2, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    const integrity = config.dataset.shimIntegrity?.trim();
    if (integrity) {
      script.integrity = integrity;
      script.crossOrigin = "anonymous";
    }
    script.onload = () => global.importShim ? resolve2(global.importShim) : reject(new Error(`Module shim ${src} did not expose importShim()`));
    script.onerror = () => reject(new Error(`Failed to load module shim ${src}`));
    document.head.append(script);
  });
  return shimPromise;
};
var isResolutionError = (error) => error instanceof TypeError && /bare specifier|resolve(?: module)? specifier|does not resolve to a valid URL/i.test(error.message);
var importMappedModule = async (name) => {
  const global = globalThis;
  if (global.importShim)
    return global.importShim(name);
  try {
    return await import(name);
  } catch (error) {
    if (!isResolutionError(error))
      throw error;
    if (shimSource())
      return (await loadShim())(name);
    throw new Error(`Could not resolve component module "${name}". Add es-module-shims with data-shim-src.`, { cause: error });
  }
};
var importComponent = (script, viewURL) => {
  const name = script.dataset.module?.trim();
  const owner = canonicalViewURL(viewURL);
  if (!name) {
    throw new Error(`Component module ${viewURL.href} requires a data-module name`);
  }
  const existing = componentModules.get(name);
  if (existing) {
    if (existing.viewURL !== owner) {
      throw new Error(`Duplicate data-module "${name}" in ${viewURL.href}; already registered by ${existing.viewURL}`);
    }
    return existing.module;
  }
  const srcAttr = script.getAttribute("src");
  const moduleURL = srcAttr ? new URL(srcAttr, viewURL.href).href : URL.createObjectURL(new Blob([
    `${script.textContent ?? ""}
//# sourceURL=${name}
`
  ], { type: "text/javascript" }));
  const importMap = document.createElement("script");
  importMap.type = "importmap";
  importMap.textContent = JSON.stringify({ imports: { [name]: moduleURL } });
  document.head.append(importMap);
  const module = importMappedModule(name);
  componentModules.set(name, { viewURL: owner, module });
  return module;
};
var OMIT_INPUT = Symbol("omit-input");
var parseInputLiteral = (value) => {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};
var inputProp = (name, value, ctx) => {
  const expr = value === "" ? name : value;
  const address = pURL(expr);
  if (ctx) {
    if (address.scope === "reserved")
      return OMIT_INPUT;
    const source = resolve(ctx, address);
    if (source)
      return () => source.read();
  }
  if (address.scope === "wrapper") {
    console.warn(`data-wrapper: unresolved cross-wrapper input "${expr}"`);
    return OMIT_INPUT;
  }
  return value === "" ? expr : parseInputLiteral(value);
};
var inputProps = (src, url, ctx) => {
  const props = Object.create(null);
  const seen = new Set;
  for (const [name, value] of url.searchParams) {
    if (seen.has(name))
      continue;
    seen.add(name);
    const prop = inputProp(name, value, ctx);
    if (prop !== OMIT_INPUT)
      props[name] = prop;
  }
  props.url = src;
  return Object.freeze(props);
};
var isCapturableSlotNode = (node) => node.nodeType !== Node.COMMENT_NODE && (node.nodeType !== Node.TEXT_NODE || !!node.textContent?.trim());
var captureSlots = (wrapper) => {
  const slots = Object.create(null);
  for (const node of [...wrapper.childNodes]) {
    if (!isCapturableSlotNode(node))
      continue;
    const key = node instanceof Element ? node.getAttribute("slot") ?? "" : "";
    (slots[key] ??= []).push(node);
  }
  for (const key of Object.keys(slots))
    Object.freeze(slots[key]);
  return Object.freeze(slots);
};
var isNestedWrapper = (wrapper) => !!wrapper.parentElement?.closest("data-wrapper");

class DataWrapper extends HTMLElement {
  _disconnectQueued = false;
  constructor() {
    super();
    this._unsubs = [];
  }
  connectedCallback() {
    const src = this.getAttribute("src");
    if (src) {
      if (isNestedWrapper(this))
        return;
      if (this._loadedSrc === src)
        return;
      Promise.resolve(load(this, src)).catch((err) => {
        throw new Error(`<data-wrapper src="${src}"> failed to load`, { cause: err });
      });
    } else
      wake(this, rootContext(this), load);
  }
  disconnectedCallback() {
    if (this._disconnectQueued)
      return;
    this._disconnectQueued = true;
    queueMicrotask(() => {
      this._disconnectQueued = false;
      if (this.isConnected)
        return;
      nextLoadVersion(this);
      unwake(this);
      this._component?.destroy();
      this._component = undefined;
      this._loadedSrc = undefined;
    });
  }
}
var load = async (wrapper, src, ctx) => {
  const version = nextLoadVersion(wrapper);
  if (wrapper._loadedSrc === src)
    return;
  const isCurrent = () => loadVersions.get(wrapper) === version;
  const url = new URL(src, document.baseURI);
  if (!isTrustedViewSource(url)) {
    console.error(`data-wrapper: blocked cross-origin src "${src}"`);
    return;
  }
  const props = inputProps(src, url, ctx);
  const res = await fetch(url);
  if (!isCurrent())
    return;
  if (!res.ok) {
    throw new Error(`Component view ${url.href} failed to load: ${res.status} ${res.statusText}`.trim());
  }
  const html = await res.text();
  if (!isCurrent())
    return;
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const scripts = tpl.content.querySelectorAll('script[type="module"][data-module]');
  if (scripts.length > 1) {
    throw new Error(`Component view ${url.href} may contain only one data-module script`);
  }
  const script = scripts[0];
  const slots = captureSlots(wrapper);
  let componentModule;
  let instance;
  const factoryUnsubs = [];
  if (script) {
    script.remove();
    componentModule = await importComponent(script, url);
    if (!isCurrent())
      return;
    const factory = componentModule.default;
    if (factory !== undefined) {
      if (typeof factory !== "function") {
        throw new Error(`Component module ${url.href} default export must be a factory function`);
      }
      try {
        const context = Object.freeze({
          wrapper,
          url,
          params: url.searchParams,
          props,
          slots,
          cleanup: (off) => factoryUnsubs.push(off)
        });
        const created = factory(context);
        if (created != null && typeof created !== "object") {
          throw new Error(`Component module ${url.href} factory must return an object or nothing`);
        }
        instance = created;
      } catch (error) {
        for (const off of factoryUnsubs.splice(0))
          off();
        throw error;
      }
    }
  }
  unwake(wrapper);
  wrapper._component?.destroy();
  wrapper.innerHTML = "";
  wrapper.append(tpl.content);
  wrapper._unsubs = factoryUnsubs;
  wrapper._component = componentModule ? new ComponentRuntime(componentModule, instance) : undefined;
  wake(wrapper, rootContext(wrapper), load);
  wrapper._loadedSrc = src;
};
if (typeof customElements !== "undefined" && !customElements.get("data-wrapper")) {
  customElements.define("data-wrapper", DataWrapper);
}
export {
  q,
  pURL,
  on,
  nearestItem,
  flush,
  emit,
  action,
  DW_FORMATTERS,
  DW_DIRECTIVES
};
