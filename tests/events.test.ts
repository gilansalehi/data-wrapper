// Ticket 031 — the `@` event model (architecture.md I2/I2a). An `@` binding
// resolves its action through the shared resolver, dispatches a bubbling,
// cancelable CustomEvent named after the action, and runs the action as that
// event's default action. Assertions are observable DOM/event behavior only.
import { test, expect, spyOn } from 'bun:test';
import { ComponentRuntime } from '../src/lib/component.ts';
import { rootContext, wake, type Wrapper } from '../src/lib/engine.ts';
import { action } from '../src/lib/index.ts';

const wrapperWithRuntime = (module: Record<string, unknown>): Wrapper => {
    const el = document.createElement('data-wrapper') as unknown as Wrapper;
    el._component = new ComponentRuntime(el, module);
    return el;
};

const el = (tag: string, attrs: Record<string, string> = {}, ...kids: Element[]): Element => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    node.append(...kids);
    return node;
};

const listTemplate = (source: string, row: Element): HTMLTemplateElement => {
    const tpl = document.createElement('template');
    tpl.setAttribute('*list', source);
    tpl.content.append(row);
    return tpl;
};

const click = (target: Element) =>
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

// --- resolution ----------------------------------------------------------------

test('an @ action resolves lexically, so a row function is callable with ./', () => {
    const toggled: unknown[] = [];
    const items = [{ id: 1, toggle() { toggled.push(1); } }];
    const wrapper = wrapperWithRuntime({ items });
    wrapper.append(el('ul', {}, listTemplate('items', el('li', {}, el('button', { '@click': './toggle' })))));
    wake(wrapper, rootContext(wrapper));

    click(wrapper.querySelector('button')!);

    expect(toggled).toEqual([1]);
});

test('an @ action reads the current function at event time', () => {
    const calls: string[] = [];
    let save = () => { calls.push('first'); };
    const wrapper = wrapperWithRuntime({ get save() { return save; } });
    const button = el('button', { '@click': 'save' });
    wrapper.append(button);
    wake(wrapper, rootContext(wrapper));

    save = () => { calls.push('second'); };
    click(button);

    expect(calls).toEqual(['second']);
});

test('an @ action updates bound DOM after the event', async () => {
    let n = 0;
    const wrapper = wrapperWithRuntime({ get n() { return n; }, bump() { n += 1; } });
    const button = el('button', { '@click': 'bump' });
    const output = el('output', { '$text': 'n' });
    wrapper.append(button, output);
    wake(wrapper, rootContext(wrapper));

    click(button);
    await Promise.resolve();

    expect(output.textContent).toBe('1');
});

// --- the event is the platform-visible part --------------------------------------

test('the action event bubbles to ancestors even when a handler runs', () => {
    let calls = 0;
    let seen: Event | undefined;
    const wrapper = wrapperWithRuntime({ save() { calls += 1; } });
    const button = el('button', { '@click': 'save' });
    wrapper.append(button);
    const page = el('div', {}, wrapper);
    page.addEventListener('save', e => { seen = e; });
    wake(wrapper, rootContext(wrapper));

    click(button);

    expect(calls).toBe(1);
    expect(seen).toBeInstanceOf(CustomEvent);
    expect((seen as CustomEvent).detail.originalEvent).toBeInstanceOf(MouseEvent);
});

test('an ancestor can veto an action by cancelling its event', () => {
    let calls = 0;
    const wrapper = wrapperWithRuntime({ remove() { calls += 1; } });
    const button = el('button', { '@click': 'remove' });
    wrapper.append(button);
    const page = el('div', {}, wrapper);
    page.addEventListener('remove', e => e.preventDefault());
    wake(wrapper, rootContext(wrapper));

    click(button);

    expect(calls).toBe(0);
});

// --- no handler: warn, still signal ------------------------------------------------

test('an unresolved @ name warns at wake and still dispatches its event', () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    let heard = false;
    try {
        const wrapper = wrapperWithRuntime({});
        const button = el('button', { '@click': 'selected' });
        wrapper.append(button);
        const page = el('div', {}, wrapper);
        page.addEventListener('selected', () => { heard = true; });
        wake(wrapper, rootContext(wrapper));

        expect(warn.mock.calls.some(args => String(args[0]).includes('selected'))).toBe(true);
        click(button);
        expect(heard).toBe(true);
    } finally {
        warn.mockRestore();
    }
});

test('a non-function row field shadows a module action: no call, a warning, the event still bubbles', () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    let moduleCalls = 0;
    let heard = false;
    try {
        const items = [{ id: 1, select: true }];
        const wrapper = wrapperWithRuntime({ items, select() { moduleCalls += 1; } });
        wrapper.append(el('ul', {}, listTemplate('items', el('li', {}, el('button', { '@click': 'select' })))));
        const page = el('div', {}, wrapper);
        page.addEventListener('select', () => { heard = true; });
        wake(wrapper, rootContext(wrapper));

        expect(warn.mock.calls.some(args => String(args[0]).includes('select'))).toBe(true);
        click(wrapper.querySelector('button')!);
        expect(moduleCalls).toBe(0);
        expect(heard).toBe(true);
    } finally {
        warn.mockRestore();
    }
});

// --- wrapper boundaries and loops ----------------------------------------------------

test("a child's event does not run a same-named parent action the parent never bound", () => {
    let calls = 0;
    const parent = wrapperWithRuntime({ save() { calls += 1; } });
    const inner = el('button');
    parent.append(el('data-wrapper', {}, inner));
    wake(parent, rootContext(parent));

    inner.dispatchEvent(new CustomEvent('save', { bubbles: true, cancelable: true }));

    expect(calls).toBe(0);
});

test('a parent can relay a child signal through a same-named action', () => {
    let calls = 0;
    const parent = wrapperWithRuntime({ save: action(() => { calls += 1; }) });
    const inner = el('button');
    parent.append(el('data-wrapper', { '@save': 'save' }, inner));
    wake(parent, rootContext(parent));

    inner.dispatchEvent(new CustomEvent('save', { bubbles: true, cancelable: true }));

    expect(calls).toBe(1);
});

test('@ bindings that trigger each other on one element each run once', () => {
    let pings = 0;
    let pongs = 0;
    const wrapper = wrapperWithRuntime({
        ping() { pings += 1; },
        pong() { pongs += 1; },
    });
    const button = el('button', { '@ping': 'pong', '@pong': 'ping' });
    wrapper.append(button);
    wake(wrapper, rootContext(wrapper));

    button.dispatchEvent(new CustomEvent('ping', { bubbles: true, cancelable: true }));

    expect(pings).toBe(1);
    expect(pongs).toBe(1);
});

// Reading an action as a value would run it every flush, and its flush would
// schedule the next one. Wiring refuses it.
test('binding an action() with $ or * throws', () => {
    const save = action(() => {});
    const bindIt = (attrs: Record<string, string>) => {
        const wrapper = wrapperWithRuntime({ save });
        wrapper.append(el('span', attrs));
        wake(wrapper, rootContext(wrapper));
    };
    expect(() => bindIt({ '$text': 'save' })).toThrow(/@event/);
    expect(() => bindIt({ '*if': 'save' })).toThrow(/@event/);
});
