// Inline SVG binding, event, and structural directive contracts.
import { expect, test } from 'bun:test';
import { ComponentRuntime } from '../src/lib/component.ts';
import { rootContext, unwake, wake, type Wrapper } from '../src/lib/engine.ts';
import { flush } from '../src/lib/index.ts';

const svgNS = 'http://www.w3.org/2000/svg';
const element = (name: string, attrs: Record<string, string> = {}) => {
    const node = document.createElementNS(svgNS, name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
};
const wrapper = (state: Record<string, unknown>) => {
    const node = document.createElement('data-wrapper') as unknown as Wrapper;
    node._component = new ComponentRuntime(state);
    return node;
};

test('SVG structural templates reject multiple roots', () => {
    for (const [directive, expression] of [['*if', 'visible'], ['*list', 'items'], ['*for', 'item of items']]) {
        const host = wrapper({ visible: false, items: [] });
        const svg = element('svg');
        const template = element('template', { [directive]: expression });
        template.append(element('circle'), element('circle'));
        svg.append(template);
        host.append(svg);
        expect(() => wake(host, rootContext(host))).toThrow(`${directive} template must contain exactly one root element`);
    }
});

test('SVG geometry and text bindings reflect initial values and changes', () => {
    let x = 10, label = 'first';
    const host = wrapper({ get x() { return x; }, get label() { return label; } });
    const svg = element('svg');
    const circle = element('circle', { '$cx': 'x', '$stroke-width': 'x' });
    const text = element('text', { '$text': 'label' });
    svg.append(circle, text); host.append(svg);
    wake(host, rootContext(host));
    expect(circle.getAttribute('cx')).toBe('10');
    expect(circle.getAttribute('stroke-width')).toBe('10');
    expect(text.textContent).toBe('first');
    x = 25; label = 'second'; flush();
    expect(circle.getAttribute('cx')).toBe('25');
    expect(circle.getAttribute('stroke-width')).toBe('25');
    expect(text.textContent).toBe('second');
    unwake(host);
});

test('SVG class binding preserves static classes across updates', () => {
    let status = 'active';
    const host = wrapper({ get status() { return status; } });
    const svg = element('svg');
    const circle = element('circle', { class: 'base', '$class': 'status' });
    svg.append(circle); host.append(svg); wake(host, rootContext(host));
    expect(circle.getAttribute('class')).toBe('base active');
    status = 'selected'; flush();
    expect(circle.getAttribute('class')).toBe('base selected');
    unwake(host);
});

test('SVG event bindings dispatch once, clean up, and work after rewake', () => {
    let calls = 0;
    const host = wrapper({ select() { calls++; } });
    const svg = element('svg');
    const circle = element('circle', { '@click': 'select' });
    svg.append(circle); host.append(svg); wake(host, rootContext(host));
    circle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(calls).toBe(1);
    unwake(host);
    circle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(calls).toBe(1);
    wake(host, rootContext(host));
    circle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(calls).toBe(2);
    unwake(host);
});

test('SVG href uses the existing URL policy', () => {
    let link = 'javascript:alert(1)';
    const host = wrapper({ get link() { return link; } });
    const svg = element('svg');
    const anchor = element('a', { '$href': 'link' });
    svg.append(anchor); host.append(svg); wake(host, rootContext(host));
    expect(anchor.getAttribute('href')).toBeNull();
    link = '#target'; flush();
    expect(anchor.getAttribute('href')).toBe('#target');
    unwake(host);
});

test('legacy SVG xlink:href binding fails explicitly instead of bypassing URL checks', () => {
    const host = wrapper({ link: 'javascript:alert(1)' });
    const svg = element('svg');
    svg.append(element('a', { '$xlink:href': 'link' }));
    host.append(svg);
    expect(() => wake(host, rootContext(host))).toThrow(/use \$href/);
    unwake(host);
});

test('SVG src templates fail clearly until supported', () => {
    const host = wrapper({ items: [] });
    const svg = element('svg');
    svg.append(element('template', { '*src': 'items' }));
    host.append(svg);
    expect(() => wake(host, rootContext(host))).toThrow(/SVG template is not supported yet/);
    unwake(host);
});

test('SVG for renders keyed SVG rows, reorders and removes without losing identity', () => {
    let items = [{ id: 1, x: 10 }, { id: 2, x: 20 }, { id: 3, x: 30 }];
    const host = wrapper({ get items() { return items; } });
    const svg = element('svg');
    const template = element('template', { '*for': 'item of items' });
    template.append(element('circle', { '$cx': 'item/x' }));
    svg.append(template); host.append(svg); wake(host, rootContext(host));
    const rows = [...svg.querySelectorAll('circle')];
    expect(rows.map(row => row.getAttribute('cx'))).toEqual(['10', '20', '30']);
    expect(rows.every(row => row.namespaceURI === svgNS)).toBe(true);
    items = [{ id: 3, x: 31 }, { id: 1, x: 11 }]; flush();
    expect([...svg.querySelectorAll('circle')]).toEqual([rows[2], rows[0]]);
    expect(rows[2].getAttribute('cx')).toBe('31');
    expect(rows[1].parentNode).toBeNull();
    unwake(host);
    wake(host, rootContext(host));
    expect([...svg.querySelectorAll('circle')].map(row => row.getAttribute('cx'))).toEqual(['31', '11']);
    unwake(host);
});

test('SVG if toggles SVG content and cleans up event listeners', () => {
    let shown = true, calls = 0;
    const host = wrapper({ get shown() { return shown; }, select() { calls++; } });
    const svg = element('svg');
    const template = element('template', { '*if': 'shown' });
    template.append(element('circle', { '@click': 'select' }));
    svg.append(template); host.append(svg); wake(host, rootContext(host));
    const first = svg.querySelector('circle')!;
    expect(first.namespaceURI).toBe(svgNS);
    first.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(calls).toBe(1);
    shown = false; flush();
    expect(svg.querySelector('circle')).toBeNull();
    first.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(calls).toBe(1);
    shown = true; flush();
    const second = svg.querySelector('circle')!;
    expect(second).not.toBe(first);
    second.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(calls).toBe(2);
    unwake(host);
    wake(host, rootContext(host));
    const rewoken = svg.querySelector('circle')!;
    rewoken.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(calls).toBe(3);
    unwake(host);
});

test('SVG style bindings replace the style attribute and update', () => {
    let style = 'fill: red; stroke-width: 2';
    const host = wrapper({ get style() { return style; } });
    const svg = element('svg');
    const circle = element('circle', { '$style': 'style' });
    svg.append(circle); host.append(svg); wake(host, rootContext(host));
    expect(circle.getAttribute('style')).toBe('fill: red; stroke-width: 2');
    style = 'fill: blue'; flush();
    expect(circle.getAttribute('style')).toBe('fill: blue');
    unwake(host);
});

test('canceling an SVG action event prevents the handler', () => {
    let calls = 0;
    const host = wrapper({ select() { calls++; } });
    const svg = element('svg');
    const circle = element('circle', { '@click': 'select' });
    svg.append(circle); host.append(svg); wake(host, rootContext(host));
    circle.addEventListener('select', event => event.preventDefault());
    circle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(calls).toBe(0);
    unwake(host);
});

test('SVG binding rejects raw HTML and inline handler sinks', () => {
    for (const attribute of ['$innerHTML', '$outerHTML', '$onclick']) {
        const host = wrapper({ content: 'unsafe' });
        const svg = element('svg');
        svg.append(element('g', { [attribute]: 'content' }));
        host.append(svg);
        expect(() => wake(host, rootContext(host))).toThrow();
        unwake(host);
    }
});

test('SVG href blocks obfuscated schemes on update without overwriting a safe URL', () => {
    let link = '#safe';
    const host = wrapper({ get link() { return link; } });
    const svg = element('svg');
    const anchor = element('a', { '$href': 'link' });
    svg.append(anchor); host.append(svg); wake(host, rootContext(host));
    expect(anchor.getAttribute('href')).toBe('#safe');
    link = 'java\tscript:alert(1)'; flush();
    expect(anchor.getAttribute('href')).toBe('#safe');
    unwake(host);
});
