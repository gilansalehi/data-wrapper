// Core mechanics — reactivity and the structural directives: the rock-solid
// tenets that tests/resolution.test.ts does not cover. Driven through the runtime
// harness and real DOM; assertions are observable behavior only, so the
// implementation underneath stays free to change.
import { test, expect, spyOn } from 'bun:test';
import { ComponentRuntime } from '../src/lib/component.ts';
import { rootContext, wake, type Wrapper } from '../src/lib/engine.ts';
import {
    DW_DIRECTIVES,
    action,
    flush,
} from '../src/lib/index.ts';

// A detached <data-wrapper> never fires connectedCallback, so each test drives
// wake() explicitly. _unsubs comes from the element's constructor.
const mount = (
    html:      string,
    module:    Record<string, unknown>,
    instance?: Record<string, unknown>,
): Wrapper => {
    const el = document.createElement('data-wrapper') as unknown as Wrapper;
    el.innerHTML = html;
    el._component = new ComponentRuntime(module, instance);
    wake(el, rootContext(el));
    return el;
};

const wrapperWithRuntime = (
    module:    Record<string, unknown>,
    instance?: Record<string, unknown>,
): Wrapper => {
    const el = document.createElement('data-wrapper') as unknown as Wrapper;
    el._component = new ComponentRuntime(module, instance);
    return el;
};

const structuralTemplate = (
    directive: string,
    source:    string,
    child:     Element,
): HTMLTemplateElement => {
    const tpl = document.createElement('template');
    tpl.setAttribute(`*${directive}`, source);
    tpl.content.append(child);
    return tpl;
};

const rowText = (el: Wrapper) =>
    [...el.querySelectorAll('li')].map(li => li.textContent);

// --- reactivity --------------------------------------------------------------

test('mutating state in an action updates the bound DOM after the call returns', async () => {
    let n = 0;
    const bump = action(() => { n += 1; });
    const el = mount('<output $text="n"></output>', { get n() { return n; }, bump });

    expect(el.querySelector('output')?.textContent).toBe('0');
    bump();
    await Promise.resolve();
    expect(el.querySelector('output')?.textContent).toBe('1');
});

test('action() wraps each function in an object independently', async () => {
    let n = 0;
    const actions = action({
        inc() { n += 1; },
        dec() { n -= 1; },
    });
    const el = mount('<output $text="n"></output>', { get n() { return n; }, ...actions });

    actions.inc();
    await Promise.resolve();
    expect(el.querySelector('output')?.textContent).toBe('1');

    actions.dec();
    await Promise.resolve();
    expect(el.querySelector('output')?.textContent).toBe('0');
});

test('action(action(fn)) returns the already wrapped function', () => {
    const once = action(() => {});
    expect(action(once)).toBe(once);
});

test('a rejecting async action does not create a floating rejection', async () => {
    const fail = action(async () => {
        throw new Error('nope');
    });

    await expect(fail()).rejects.toThrow('nope');
    await Promise.resolve();
});

test('an external action-wrapped writer flushes consuming runtimes', async () => {
    let n = 0;
    const write = action(() => { n += 1; });
    const el = mount('<output $text="n"></output>', { get n() { return n; } });

    write();
    await Promise.resolve();

    expect(el.querySelector('output')?.textContent).toBe('1');
});

// The parser lowercases `$readOnly` to `readonly`; `$` still finds the
// property. A name with no matching property is an attribute.
test('$ writes a property matched regardless of case, else an attribute', () => {
    const el = wrapperWithRuntime({ locked: false, tip: 'hi' });
    const input = document.createElement('input');
    input.setAttribute('$readonly', 'locked');
    input.setAttribute('$data-tip', 'tip');
    el.append(input);
    wake(el, rootContext(el));

    expect(input.readOnly).toBe(false);
    expect(input.hasAttribute('readonly')).toBe(false);
    expect(input.getAttribute('data-tip')).toBe('hi');
});

test('nullish text bindings clear stale DOM text', () => {
    let label: string | null = 'Ready';
    const clear = action(() => { label = null; });
    const el = mount('<output $text="label"></output>', { get label() { return label; }, clear });

    expect(el.querySelector('output')?.textContent).toBe('Ready');
    clear();
    flush();
    expect(el.querySelector('output')?.textContent).toBe('');
});

test('inline wrappers rewire after a real disconnect and reconnect', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    const el = document.createElement('data-wrapper') as unknown as Wrapper;
    el.innerHTML = '<output $text="Ready"></output>';

    try {
        document.body.append(el);
        expect(el.querySelector('output')?.textContent).toBe('Ready');

        el.remove();
        await Promise.resolve();
        el.querySelector('output')!.textContent = 'stale';

        document.body.append(el);
        expect(el.querySelector('output')?.textContent).toBe('Ready');
    } finally {
        el.remove();
        await Promise.resolve();
        warn.mockRestore();
    }
});

// --- structural directives ---------------------------------------------------

test('*if adds its body when truthy and removes it when falsy', () => {
    let show = true;
    const toggle = action(() => { show = !show; });
    const el = wrapperWithRuntime({ get show() { return show; }, toggle });
    const span = document.createElement('span');
    span.className = 'body';
    const div = document.createElement('div');
    div.append(structuralTemplate('if', 'show', span));
    el.append(div);
    wake(el, rootContext(el));

    expect(el.querySelector('.body')).not.toBeNull();
    toggle();
    flush();
    expect(el.querySelector('.body')).toBeNull();
});

test('*list updates a row in place and removes a dropped row', () => {
    let items = [{ id: 1, label: 'a' }, { id: 2, label: 'b' }];
    const setItems = action((next: typeof items) => { items = next; });
    const el = wrapperWithRuntime({ get items() { return items; }, setItems });
    const li = document.createElement('li');
    li.setAttribute('$text', './label');
    const ul = document.createElement('ul');
    ul.append(structuralTemplate('list', 'items', li));
    el.append(ul);
    wake(el, rootContext(el));
    expect(rowText(el)).toEqual(['a', 'b']);

    setItems([{ id: 1, label: 'A' }]);
    flush();
    expect(rowText(el)).toEqual(['A']);
});

test('*list renders equal unkeyed items separately and retains surviving occurrences', () => {
    let items = [{ label: 'same' }, { label: 'same' }, { label: 'other' }];
    const el = wrapperWithRuntime({
        get items() { return items; },
    });
    const li = document.createElement('li');
    li.setAttribute('$text', './label');
    const ul = document.createElement('ul');
    ul.append(structuralTemplate('list', 'items', li));
    el.append(ul);
    wake(el, rootContext(el));
    const original = [...el.querySelectorAll('li')];
    expect(rowText(el)).toEqual(['same', 'same', 'other']);

    items = [{ label: 'other' }, { label: 'same' }, { label: 'same' }];
    flush();
    expect([...el.querySelectorAll('li')]).toEqual([original[2], original[0], original[1]]);

    items = [{ label: 'same' }];
    flush();
    expect(rowText(el)).toEqual(['same']);
    expect(el.querySelector('li')).toBe(original[0]);
});

test('*list renders duplicate explicit keys and warns once while the collision persists', () => {
    const warning = spyOn(console, 'warn').mockImplementation(() => {});
    try {
        let items = [{ id: 1, label: 'first' }, { id: 1, label: 'second' }];
        const el = wrapperWithRuntime({
            get items() { return items; },
        });
        const li = document.createElement('li');
        li.setAttribute('$text', './label');
        const ul = document.createElement('ul');
        ul.append(structuralTemplate('list', 'items', li));
        el.append(ul);
        wake(el, rootContext(el));
        expect(rowText(el)).toEqual(['first', 'second']);
        expect(warning).toHaveBeenCalledTimes(1);
        const original = [...el.querySelectorAll('li')];

        items = [{ id: 1, label: 'updated first' }, { id: 1, label: 'updated second' }];
        flush();
        expect(rowText(el)).toEqual(['updated first', 'updated second']);
        expect([...el.querySelectorAll('li')]).toEqual(original);
        expect(warning).toHaveBeenCalledTimes(1);
    } finally {
        warning.mockRestore();
    }
});

test('*list renders, reorders, and removes rows from a compact template', () => {
    let items = [
        { id: 1, label: 'a' },
        { id: 2, label: 'b' },
        { id: 3, label: 'c' },
    ];
    const setItems = action((next: typeof items) => { items = next; });
    const el = wrapperWithRuntime({ get items() { return items; }, setItems });
    const li = document.createElement('li');
    li.setAttribute('$text', './label');
    const ul = document.createElement('ul');
    ul.append(structuralTemplate('list', 'items', li));
    el.append(ul);
    wake(el, rootContext(el));

    expect(rowText(el)).toEqual(['a', 'b', 'c']);

    setItems([
        { id: 3, label: 'C' },
        { id: 1, label: 'A' },
    ]);
    flush();

    expect(rowText(el)).toEqual(['C', 'A']);
});

test('*list removes an early row without moving surviving rows', () => {
    let items = Array.from({ length: 20 }, (_, id) => ({ id, label: String(id) }));
    const el = wrapperWithRuntime({ get items() { return items; } });
    const li = document.createElement('li');
    li.setAttribute('$text', './label');
    const ul = document.createElement('ul');
    ul.append(structuralTemplate('list', 'items', li));
    el.append(ul);
    wake(el, rootContext(el));
    const original = [...ul.querySelectorAll('li')];
    const inserts = spyOn(ul, 'insertBefore');
    try {
        items = items.filter(item => item.id !== 2);
        flush();
        expect([...ul.querySelectorAll('li')]).toEqual(original.filter((_, i) => i !== 2));
        expect(inserts).not.toHaveBeenCalled();
    } finally {
        inserts.mockRestore();
    }
});

test('*list swaps distant keyed rows with two moves and preserves their nodes', () => {
    let items = Array.from({ length: 20 }, (_, id) => ({ id, label: String(id) }));
    const el = wrapperWithRuntime({ get items() { return items; } });
    const li = document.createElement('li');
    li.setAttribute('$text', './label');
    const ul = document.createElement('ul');
    ul.append(structuralTemplate('list', 'items', li));
    el.append(ul);
    wake(el, rootContext(el));
    const expected = [...ul.querySelectorAll('li')];
    [expected[1], expected[18]] = [expected[18], expected[1]];
    const inserts = spyOn(ul, 'insertBefore');
    try {
        items = [...items];
        [items[1], items[18]] = [items[18], items[1]];
        flush();
        expect([...ul.querySelectorAll('li')]).toEqual(expected);
        expect(inserts).toHaveBeenCalledTimes(2);
    } finally {
        inserts.mockRestore();
    }
});

test('sibling *list templates in one container keep their own rows', () => {
    let fruits = [{ id: 'f1', label: 'apple' }];
    let veg    = [{ id: 'v1', label: 'kale' }];
    const setFruits = action((next: typeof fruits) => { fruits = next; });
    const el = wrapperWithRuntime({ get fruits() { return fruits; }, get veg() { return veg; } });
    const row = () => { const li = document.createElement('li'); li.setAttribute('$text', './label'); return li; };
    const ul = document.createElement('ul');
    ul.append(structuralTemplate('list', 'fruits', row()), structuralTemplate('list', 'veg', row()));
    el.append(ul);
    wake(el, rootContext(el));

    setFruits([{ id: 'f1', label: 'apple' }, { id: 'f2', label: 'pear' }]);
    flush();

    expect(rowText(el).sort()).toEqual(['apple', 'kale', 'pear']);
});

// Rows are cells like any runtime binding: re-read on flush, written only on
// an Object.is change.
test('a row field changed in place updates on the next flush', () => {
    const items = [{ id: 1, label: 'a' }];
    const rename = action(() => { items[0].label = 'b'; });
    const el = wrapperWithRuntime({ items, rename });
    const li = document.createElement('li');
    li.setAttribute('$text', './label');
    const ul = document.createElement('ul');
    ul.append(structuralTemplate('list', 'items', li));
    el.append(ul);
    wake(el, rootContext(el));

    rename();
    flush();

    expect(rowText(el)).toEqual(['b']);
});

test('a filtered computed list drops an item when its flag flips', () => {
    const todos = [{ id: 1, label: 'a', done: false }, { id: 2, label: 'b', done: false }];
    const toggle = action(() => { todos[0].done = true; });
    const el = wrapperWithRuntime({ visible: () => todos.filter(t => !t.done), toggle });
    const li = document.createElement('li');
    li.setAttribute('$text', './label');
    const ul = document.createElement('ul');
    ul.append(structuralTemplate('list', 'visible', li));
    el.append(ul);
    wake(el, rootContext(el));

    toggle();
    flush();

    expect(rowText(el)).toEqual(['b']);
});

test('a row update leaves unchanged fields alone', () => {
    let items = [{ id: 1, name: 'a', n: 1 }];
    const setItems = action((next: typeof items) => { items = next; });
    const el = wrapperWithRuntime({ get items() { return items; }, setItems });
    const input = document.createElement('input');
    input.setAttribute('$value', './name');
    input.setAttribute('$title', './n');
    const ul = document.createElement('ul');
    ul.append(structuralTemplate('list', 'items', input));
    el.append(ul);
    wake(el, rootContext(el));

    const field = el.querySelector('input')!;
    field.value = 'typed';
    setItems([{ id: 1, name: 'a', n: 2 }]);
    flush();

    expect(field.title).toBe('2');
    expect(field.value).toBe('typed');
});

test('removing a row tears down subscriptions created by nested lists', () => {
    let cleaned = 0;
    DW_DIRECTIVES.set('track-011', ({ cleanup }) => {
        cleanup(() => { cleaned += 1; });
        return () => {};
    });

    let groups = [
        { id: 1, children: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] },
    ];
    const setGroups = action((next: typeof groups) => { groups = next; });
    const el = wrapperWithRuntime({ get groups() { return groups; }, setGroups });
    const span = document.createElement('span');
    span.setAttribute('*track-011', './label');
    const li = document.createElement('li');
    li.append(structuralTemplate('list', './children', span));
    const ul = document.createElement('ul');
    ul.append(structuralTemplate('list', 'groups', li));
    el.append(ul);

    try {
        wake(el, rootContext(el));
        expect(cleaned).toBe(0);

        setGroups([]);
        flush();

        expect(cleaned).toBe(2);
    } finally {
        DW_DIRECTIVES.delete('track-011');
    }
});

// --- *for ---------------------------------------------------------------------

const li = (attrs: Record<string, string>): Element => {
    const node = document.createElement('li');
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
};

const listOf = (directive: string, source: string, child: Element) => {
    const ul = document.createElement('ul');
    ul.append(structuralTemplate(directive, source, child));
    return ul;
};

test('*for names each row item, and updates it like any row', () => {
    let todos = [{ id: 1, title: 'a', done: false }, { id: 2, title: 'b', done: true }];
    const el = wrapperWithRuntime({ todos: () => todos });
    el.append(listOf('for', 'todo of todos', li({ '$text': 'todo/title', '$class': 'todo/done?bool=done:' })));
    wake(el, rootContext(el));

    expect(rowText(el)).toEqual(['a', 'b']);
    expect([...el.querySelectorAll('li')].map(n => n.className)).toEqual(['', 'done']);
    todos[0].title = 'a2';
    todos = [...todos, { id: 3, title: 'c', done: false }];
    flush();
    expect(rowText(el)).toEqual(['a2', 'b', 'c']);
});

test('*for over primitives binds the item itself', () => {
    const el = wrapperWithRuntime({ tags: ['x', 'y'] });
    el.append(listOf('for', 'tag of tags', li({ '$text': 'tag' })));
    wake(el, rootContext(el));

    expect(rowText(el)).toEqual(['x', 'y']);
});

test('nested *for rows read the outer item by name', () => {
    const el = wrapperWithRuntime({ groups: [{ id: 1, name: 'g', tags: ['x', 'y'] }] });
    const inner = li({ '$text': 'group/name' });
    const outer = document.createElement('div');
    outer.append(listOf('for', 'tag of group/tags', inner));
    el.append(structuralTemplate('for', 'group of groups', outer));
    wake(el, rootContext(el));

    expect(rowText(el)).toEqual(['g', 'g']);
});

// With an alias, bare names see only the alias: a row field no longer shadows
// a component name, and `./` still reads fields explicitly.
test('*for rows expose bare names only through the alias', () => {
    const el = wrapperWithRuntime({ items: [{ id: 1, label: 'row' }], label: 'component' });
    const row = li({});
    const bare = document.createElement('span');
    bare.setAttribute('$text', 'label');
    const field = document.createElement('b');
    field.setAttribute('$text', './label');
    row.append(bare, field);
    el.append(listOf('for', 'item of items', row));
    wake(el, rootContext(el));

    expect(el.querySelector('span')?.textContent).toBe('component');
    expect(el.querySelector('b')?.textContent).toBe('row');
});

test('"item of list" on a directive without rows throws', () => {
    const el = wrapperWithRuntime({ items: [] });
    el.append(structuralTemplate('if', 'item of items', document.createElement('span')));
    expect(() => wake(el, rootContext(el))).toThrow(/does not take "item of list"/);
});

// --- events ------------------------------------------------------------------

test('@event modifiers prevent default, stop propagation, and stop later listeners', () => {
    let reported = false;
    let bubbled = false;
    let later = false;
    const el = wrapperWithRuntime({
        report() { reported = true; },
    });
    const button = document.createElement('button');
    button.setAttribute('@click', 'report?prevent&stop&immediate');
    el.append(button);
    wake(el, rootContext(el));
    el.addEventListener('click', () => { bubbled = true; });
    button.addEventListener('click', () => { later = true; });

    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    const allowed = button.dispatchEvent(event);

    expect(reported).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(allowed).toBe(false);
    expect(bubbled).toBe(false);
    expect(later).toBe(false);
});

test('@event actions named like native events run once', () => {
    let calls = 0;
    let original: Event | undefined;
    const el = wrapperWithRuntime({
        click(event: CustomEvent<{ originalEvent: Event }>) {
            calls += 1;
            original = event.detail.originalEvent;
        },
    });
    const button = document.createElement('button');
    button.setAttribute('@click', 'click');
    el.append(button);
    wake(el, rootContext(el));

    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(calls).toBe(1);
    expect(original).toBeInstanceOf(MouseEvent);
});

test('@event bindings can listen to custom events', () => {
    let calls = 0;
    let original: Event | undefined;
    const el = wrapperWithRuntime({
        handle(event: CustomEvent<{ originalEvent: Event }>) {
            calls += 1;
            original = event.detail.originalEvent;
        },
    });
    const button = document.createElement('button');
    button.setAttribute('@select', 'handle');
    el.append(button);
    wake(el, rootContext(el));

    button.dispatchEvent(new CustomEvent('select', { bubbles: true }));

    expect(calls).toBe(1);
    expect(original).toBeInstanceOf(CustomEvent);
});
