// The built-in directives, written against the public directive API only.
// Rule: this file imports nothing but types that `index.ts` exports. If a
// built-in needs something private, the public API is incomplete — fix the
// API, not this file.
import type { DirectiveContext, DirectiveHandler, Item, Owner, RowOwner } from './engine.ts';

type Wake = DirectiveContext['wake'];

// SVG's <template> is an ordinary SVG element, not an HTMLTemplateElement.
// Keep its children detached as a prototype and restore them on teardown.
const templateBody = (el: Element, cleanup: DirectiveContext['cleanup']): DocumentFragment => {
    if (el.namespaceURI !== 'http://www.w3.org/2000/svg') return (el as HTMLTemplateElement).content;
    const body = el.ownerDocument.createDocumentFragment();
    while (el.firstChild) body.append(el.firstChild);
    cleanup(() => el.append(body));
    return body;
};

const firstElement = (body: DocumentFragment): Element | null =>
    (body.cloneNode(true) as DocumentFragment).firstElementChild;

// Structural rows and conditionals own one element. Ignore formatting and
// comments, but never silently discard a second element or authored text.
const requireSingleRoot = (body: DocumentFragment, directive: string): void => {
    const invalidText = [...body.childNodes].some(node =>
        node.nodeType === Node.TEXT_NODE && !!node.textContent?.trim());
    if (body.childElementCount !== 1 || invalidText) {
        throw new Error(`data-wrapper: ${directive} template must contain exactly one root element (whitespace and comments are allowed)`);
    }
};

// Inserts nodes before `anchor` inside `block`: the block owns them, and its
// elements are woken under it.
const mount = (block: Owner, anchor: ChildNode, nodes: ChildNode[], wake: Wake): Owner => {
    for (const node of nodes) anchor.parentNode?.insertBefore(node, anchor);
    block.cleanup(() => { for (const node of nodes) node.remove(); });
    for (const node of nodes) if (node instanceof Element) wake(node, block.ctx);
    return block;
};

// --- *list -------------------------------------------------------------------

type ListRow = { node: Element; owner: RowOwner };

// `*list` lives on the <template>. The template's body is the row; the
// template's parent is the container. The template itself never renders.
// `*for="todo of todos"` is the same directive with an alias: each row's item
// is named `todo` (the engine builds rows with it; nothing changes here).
// Rows are keyed (default `id`, `?key=field` to override, JSON as a last
// resort): kept rows update in place, new rows wake last, dropped rows are
// disposed.
export const listDirective: DirectiveHandler = ({ el, params, row, wake, cleanup }) => {
    const tpl       = el;
    const container = tpl.parentElement;
    if (!container) return () => {};
    const body = templateBody(tpl, cleanup);
    requireSingleRoot(body, tpl.hasAttribute('*for') ? '*for' : '*list');

    const rows    = new Map<unknown, ListRow>();
    const keyProp = params.get('key') || 'id';
    let previousKeys: unknown[] = [];
    const duplicateSlots = new Map<unknown, symbol[]>();
    let warnedKeys = new Set<unknown>();

    return value => {
        const items  = (Array.isArray(value) ? value : []) as Item[];
        const keyed = items.map(item => ({ item, id: item[keyProp] ?? JSON.stringify(item) }));
        let active = new Set<unknown>(keyed.map(({ id }) => id));
        const fresh: ListRow[] = [];

        // Equal values still need separate DOM rows. Match repeated keys by
        // occurrence, keeping tokens stable while those occurrences survive.
        // Duplicate explicit keys are ambiguous, so warn without dropping data.
        if (active.size !== keyed.length) {
            const seen = new Map<unknown, number>();
            const explicit = new Set<unknown>();
            const warnings = new Set<unknown>();
            for (const entry of keyed) {
                const original = entry.id;
                if (entry.item[keyProp] != null) {
                    if (explicit.has(original)) warnings.add(original);
                    explicit.add(original);
                }
                const occurrence = seen.get(original) ?? 0;
                seen.set(original, occurrence + 1);
                if (occurrence === 0) continue;
                let slots = duplicateSlots.get(original);
                if (!slots) duplicateSlots.set(original, slots = []);
                entry.id = slots[occurrence - 1] ??= Symbol('duplicate list item');
            }
            for (const key of warnings) {
                if (!warnedKeys.has(key)) console.warn('data-wrapper: duplicate list key', key, `(${keyProp}); rows match by occurrence`);
            }
            warnedKeys = warnings;
            for (const key of duplicateSlots.keys()) if ((seen.get(key) ?? 0) < 2) duplicateSlots.delete(key);
            active = new Set(keyed.map(({ id }) => id));
        } else {
            duplicateSlots.clear();
            warnedKeys.clear();
        }

        // Remove dropped rows before positioning survivors so a deleted row
        // cannot force every following row to move around it.
        for (const [id, r] of rows) {
            if (active.has(id)) continue;
            r.owner.dispose();
            rows.delete(id);
        }

        // A direct exchange of two existing keys only needs two DOM moves.
        // All other changes continue through the normal reconciliation below.
        if (keyed.length === previousKeys.length && active.size === keyed.length) {
            let first = -1, second = -1, differences = 0;
            for (let i = 0; i < keyed.length; i++) {
                if (Object.is(keyed[i].id, previousKeys[i])) continue;
                if (++differences === 1) first = i;
                else if (differences === 2) second = i;
                else break;
            }
            if (differences === 2 && Object.is(keyed[first].id, previousKeys[second])
                && Object.is(keyed[second].id, previousKeys[first])) {
                const a = rows.get(previousKeys[first])?.node;
                const b = rows.get(previousKeys[second])?.node;
                if (a?.parentNode === container && b?.parentNode === container) {
                    const afterB = b.nextSibling;
                    container.insertBefore(b, a);
                    if (a.nextSibling !== afterB) container.insertBefore(a, afterB);
                }
            }
        }

        let cursor: ChildNode | null = tpl.nextSibling;
        for (const { item, id } of keyed) {

            let r = rows.get(id);
            if (!r) {
                const node = firstElement(body)!;
                const owner = row(item);
                owner.cleanup(() => node.remove());
                r = { node, owner };
                rows.set(id, r);
                fresh.push(r);
            } else {
                r.owner.update(item);
            }
            if (r.node.parentNode !== container || (r.node !== cursor && r.node.nextSibling !== cursor))
                container.insertBefore(r.node, cursor);
            cursor = r.node.nextSibling;
        }

        for (const r of fresh) wake(r.node, r.owner.ctx);
        previousKeys = keyed.map(({ id }) => id);
    };
};
listDirective.params = ['key'];
listDirective.alias  = true;

// --- *if ---------------------------------------------------------------------

// `*if` also lives on the <template>. Truthy → clone the body in place; falsy →
// dispose it. An anchor comment marks the slot so re-show lands at the same point.
export const ifDirective: DirectiveHandler = ({ el, block, wake, cleanup }) => {
    const tpl    = el;
    const body   = templateBody(tpl, cleanup);
    requireSingleRoot(body, '*if');
    const anchor = el.ownerDocument.createComment('dw-if');
    tpl.replaceWith(anchor);
    if (tpl.namespaceURI === 'http://www.w3.org/2000/svg') cleanup(() => anchor.replaceWith(tpl));

    let live: Owner | null = null;

    return value => {
        if (value && !live) {
            const node = firstElement(body);
            if (node) live = mount(block(), anchor, [node], wake);
        } else if (!value && live) {
            live.dispose();
            live = null;
        }
    };
};

// --- *src --------------------------------------------------------------------

const isChildNode = (value: unknown): value is ChildNode =>
    value instanceof Node && 'remove' in value;

const isNodeList = (value: unknown): value is readonly ChildNode[] =>
    Array.isArray(value) && value.every(isChildNode);

// What a `*src` value projects: a non-empty string loads a child wrapper;
// captured nodes project by value; anything else falls back to the template.
const outletNodes = (value: unknown, tpl: HTMLTemplateElement): ChildNode[] => {
    const src = typeof value === 'string' ? value.trim() : '';
    if (src) {
        const child = document.createElement('data-wrapper');
        child.setAttribute('src', src);
        return [child];
    }
    const projected = isChildNode(value) ? [value]
        : isNodeList(value) && value.length ? [...value]
        : null;
    if (!projected) return [...(tpl.content.cloneNode(true) as DocumentFragment).childNodes];
    for (const node of projected) if (node instanceof Element) node.removeAttribute('slot');
    return projected;
};

// `*src` is a composition outlet: each new value replaces the outlet's block.
export const srcDirective: DirectiveHandler = ({ el, block, wake }) => {
    const tpl    = el as HTMLTemplateElement;
    const anchor = document.createComment('dw-src');
    tpl.replaceWith(anchor);

    let live: Owner | null = null;

    return value => {
        live?.dispose();
        live = mount(block(), anchor, outletNodes(value, tpl), wake);
    };
};
