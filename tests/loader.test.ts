import { expect, spyOn, test } from 'bun:test';
import { load } from '../src/lib/element.ts';
import type { Wrapper } from '../src/lib/engine.ts';

const deferred = <T>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(done => { resolve = done; });
    return { promise, resolve };
};

test('a slower earlier load cannot replace a newer view', async () => {
    const first = deferred<Response>();
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async (url: URL) =>
        url.pathname === '/first.html' ? first.promise : new Response('<p id="second">second</p>')
    ) as unknown as typeof fetch);
    const wrapper = document.createElement('data-wrapper') as Wrapper;

    try {
        const earlier = load(wrapper, 'http://example.test/first.html');
        await load(wrapper, 'http://example.test/second.html');
        first.resolve(new Response('<p id="first">first</p>'));
        await earlier;

        expect(wrapper.querySelector('#second')?.textContent).toBe('second');
        expect(wrapper.querySelector('#first')).toBeNull();
        expect(wrapper._loadedSrc).toBe('http://example.test/second.html');
    } finally {
        fetchSpy.mockRestore();
    }
});

test('a load finishing after disconnect leaves the wrapper empty', async () => {
    const response = deferred<Response>();
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async () =>
        response.promise
    ) as unknown as typeof fetch);
    const wrapper = document.createElement('data-wrapper') as Wrapper;
    document.body.append(wrapper);

    try {
        const pending = load(wrapper, 'http://example.test/late.html');
        wrapper.remove();
        await Promise.resolve();
        response.resolve(new Response('<p id="late">late</p>'));
        await pending;

        expect(wrapper.querySelector('#late')).toBeNull();
        expect(wrapper._loadedSrc).toBeUndefined();
    } finally {
        wrapper.remove();
        fetchSpy.mockRestore();
    }
});

test('requesting the already displayed view cancels a pending replacement', async () => {
    const replacement = deferred<Response>();
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async (url: URL) =>
        url.pathname === '/replacement.html' ? replacement.promise : new Response('<p id="original">original</p>')
    ) as unknown as typeof fetch);
    const wrapper = document.createElement('data-wrapper') as Wrapper;

    try {
        await load(wrapper, 'http://example.test/original.html');
        const pending = load(wrapper, 'http://example.test/replacement.html');
        await load(wrapper, 'http://example.test/original.html');
        replacement.resolve(new Response('<p id="replacement">replacement</p>'));
        await pending;

        expect(wrapper.querySelector('#original')?.textContent).toBe('original');
        expect(wrapper.querySelector('#replacement')).toBeNull();
    } finally {
        fetchSpy.mockRestore();
    }
});
