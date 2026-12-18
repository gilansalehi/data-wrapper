// Custom directive API contract (ticket 007). A directive registered in
// DW_DIRECTIVES is invoked with the DirectiveContext, returns an updater the
// framework drives reactively, can wake nested DOM under the handed context, and
// can register teardown via cleanup(). Driven through wake + the real DOM; DOM is
// built with createElement so token attributes survive.
import { test, expect } from 'bun:test';
import { ComponentRuntime } from '../src/lib/component.ts';
import { rootContext, unwake, wake, type Wrapper } from '../src/lib/engine.ts';
import {
    DW_DIRECTIVES,
    DW_FORMATTERS,
    flush,
    type DirectiveContext,
} from '../src/lib/index.ts';

const el = (tag: string, attrs: Record<string, string> = {}, ...kids: Element[]): Element => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    node.append(...kids);
    return node;
};

const mount = (body: Element, module: Record<string, unknown>): Wrapper => {
    const wrapper = document.createElement('data-wrapper') as unknown as Wrapper;
    wrapper.append(body);
    wrapper._component = new ComponentRuntime(module);
    wake(wrapper, rootContext(wrapper));
    return wrapper;
};

test('built-in row and conditional templates require one root element', () => {
    for (const [directive, expression] of [['list', 'items'], ['for', 'item of items'], ['if', 'visible']]) {
        const template = document.createElement('template');
        template.setAttribute(`*${directive}`, expression);
        template.content.append(document.createElement('span'), document.createElement('span'));
        expect(() => mount(el('div', {}, template), { items: [], visible: false }))
            .toThrow(`*${directive} template must contain exactly one root element`);

        const textTemplate = document.createElement('template');
        textTemplate.setAttribute(`*${directive}`, expression);
        textTemplate.content.append(document.createElement('span'), 'unrendered text');
        expect(() => mount(el('div', {}, textTemplate), { items: [], visible: false }))
            .toThrow('exactly one root element');

        const empty = document.createElement('template');
        empty.setAttribute(`*${directive}`, expression);
        expect(() => mount(el('div', {}, empty), { items: [], visible: false }))
            .toThrow('exactly one root element');
    }
});

test('single-root templates allow surrounding whitespace and comments', () => {
    const template = document.createElement('template');
    template.setAttribute('*if', 'visible');
    template.content.append(' \n', document.createComment('note'), document.createElement('span'), '\n ');
    expect(mount(el('div', {}, template), { visible: true }).querySelectorAll('span')).toHaveLength(1);
});

test('a custom directive is invoked with the context, and its updater runs reactively', () => {
    let received: DirectiveContext | undefined;
    let rendered: unknown;
    DW_DIRECTIVES.set('probe', dctx => { received = dctx; return v => { rendered = v; }; });
    try {
        let count = 0;
        mount(el('div', { '*probe': 'count' }), { get count() { return count; } });

        expect(received?.el).toBeInstanceOf(Element);
        expect(received?.path).toBe('count');
        expect(received?.ctx).toBeDefined();
        expect(typeof received?.wake).toBe('function');
        expect(typeof received?.cleanup).toBe('function');

        expect(rendered).toBe(0);
        count = 5;
        flush();
        expect(rendered).toBe(5);
    } finally {
        DW_DIRECTIVES.delete('probe');
    }
});

test('a custom directive can wake nested DOM under the handed context', () => {
    DW_DIRECTIVES.set('grow', ({ el, ctx, wake }) => () => {
        const span = document.createElement('span');
        span.setAttribute('$text', 'label');
        el.append(span);
        wake(span, ctx);
    });
    try {
        const wrapper = mount(el('div', { '*grow': 'label' }), { label: 'hi' });
        expect(wrapper.querySelector('span')?.textContent).toBe('hi');
    } finally {
        DW_DIRECTIVES.delete('grow');
    }
});

// --- ticket 033: block(), row(), and owned params ----------------------------

test('block() lets a re-rendering directive dispose what the last render woke', () => {
    let live = 0;
    DW_DIRECTIVES.set('probe-033', ({ cleanup }) => { live += 1; cleanup(() => { live -= 1; }); return () => {}; });
    DW_DIRECTIVES.set('rerender-033', ({ el, block, wake }) => {
        let current: ReturnType<typeof block> | null = null;
        return () => {
            current?.dispose();
            current = block();
            const span = document.createElement('span');
            span.setAttribute('*probe-033', 'n');
            el.replaceChildren(span);
            current.cleanup(() => span.remove());
            wake(span, current.ctx);
        };
    });
    try {
        let n = 0;
        mount(el('div', { '*rerender-033': 'n' }), { get n() { return n; } });
        n = 1; flush();
        n = 2; flush();
        expect(live).toBe(1);
    } finally {
        DW_DIRECTIVES.delete('probe-033');
        DW_DIRECTIVES.delete('rerender-033');
    }
});

test('row() gives a custom directive a row scope that ./ bindings read and update() refreshes', () => {
    DW_DIRECTIVES.set('one-033', ({ el, row, wake }) => {
        let owner: ReturnType<typeof row> | null = null;
        return value => {
            if (!owner) {
                owner = row(value as Record<string, unknown>);
                const span = document.createElement('span');
                span.setAttribute('$text', './label');
                el.append(span);
                wake(span, owner.ctx);
            } else {
                owner.update(value as Record<string, unknown>);
            }
        };
    });
    try {
        let pick = { id: 1, label: 'first' };
        const wrapper = mount(el('div', { '*one-033': 'pick' }), { get pick() { return pick; } });
        expect(wrapper.querySelector('span')?.textContent).toBe('first');
        pick = { id: 1, label: 'second' };
        flush();
        expect(wrapper.querySelector('span')?.textContent).toBe('second');
    } finally {
        DW_DIRECTIVES.delete('one-033');
    }
});

test('an unknown query param throws instead of being ignored', () => {
    expect(() => mount(el('span', { '$text': 'name?trimm' }), { name: 'x' })).toThrow(/trimm/);
    expect(() => mount(el('button', { '@click': 'save?prevnt' }), { save() {} })).toThrow(/prevnt/);
    expect(() => mount(el('span', { '$text': 'name?key=id' }), { name: 'x' })).toThrow(/key/);
});

test('a directive owns the params it declares', () => {
    let tone = null as string | null;
    const badge = Object.assign(
        ({ params }: DirectiveContext) => { tone = params.get('tone'); return () => {}; },
        { params: ['tone'] },
    );
    DW_DIRECTIVES.set('badge-033', badge);
    try {
        mount(el('span', { '*badge-033': 'n?tone=warn&fixed=1' }), { n: 1 });
        expect(tone).toBe('warn');
    } finally {
        DW_DIRECTIVES.delete('badge-033');
    }
});

test('a custom directive registers teardown through cleanup()', () => {
    let cleaned = 0;
    DW_DIRECTIVES.set('track', ({ cleanup }) => { cleanup(() => { cleaned += 1; }); return () => {}; });
    try {
        const wrapper = mount(el('div', { '*track': 'x' }), { x: 1 });
        expect(cleaned).toBe(0);
        unwake(wrapper);
        expect(cleaned).toBe(1);
    } finally {
        DW_DIRECTIVES.delete('track');
    }
});

// customElements.define semantics: a name no binding can reach, or one already
// taken, throws at registration. Replacing on purpose is delete-then-set.
test('registries refuse unreachable names and redefinition', () => {
    const noop = () => () => {};
    expect(() => DW_DIRECTIVES.set('myBadge', noop)).toThrow(/myBadge/);
    expect(() => DW_DIRECTIVES.set('list', noop)).toThrow(/already registered/);
    expect(() => DW_FORMATTERS.set('a&b', v => v)).toThrow(/a&b/);
    expect(() => DW_FORMATTERS.set('trim', v => v)).toThrow(/already registered/);
});
