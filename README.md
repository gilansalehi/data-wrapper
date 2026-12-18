# data-wrapper

data-wrapper is a zero-dependency, HTML-first reactivity library built around
one Web Component. A component view is an HTML file with an optional module
script. The view binds DOM effects to live module exports with three tokens:
`$` for DOM properties, `*` for directives, and `@` for events.

There is no build step, virtual DOM, JSX, or component compiler.

```html
<script src="https://data-wrapper.org/dist/data-wrapper.min.js"></script>
<data-wrapper src="counter.html"></data-wrapper>
```

```html
<!-- counter.html -->
<script type="module" data-module="@view/counter">
    export let count = 0;
    export const doubled = () => count * 2;
    export function inc(event) {
        count += Number(event.target.value);
    }
</script>

<button @click="inc?prevent" value="1">+1</button>
<output $text="count"></output>
<output $text="doubled"></output>
```

Named exports are the view's shared state surface. A binding such as
`$text="count"` reads the current value of the exported binding and updates when
the component runtime flushes. Functions used as values are called before the
DOM is updated, so `doubled` can derive from `count` without creating a separate
state container.

If a component module imports public APIs such as `action`, `flush`, or
`DW_FORMATTERS` from `data-wrapper`, add an import map in the host page before
the framework script:

```html
<script type="importmap">
{
    "imports": {
        "data-wrapper": "https://data-wrapper.org/dist/data-wrapper.js"
    }
}
</script>
```

## Three Tokens

The template syntax is intentionally small:

| Token | Example | Meaning |
| --- | --- | --- |
| `$` | `$text="label"` | Read a binding and write it to a DOM property or attribute. |
| `*` | `*list="items"` | Read a binding and drive a structural directive. |
| `@` | `@click="save"` | Listen for an event and invoke a component action. |

The built-in directives are `*list`, `*for`, `*if`, and `*src`. A `*list` directive
creates a row binding context for each item; `*for="todo of todos"` is the same
directive with a name for each item (`todo/done`). A `*if` directive inserts or removes
a template body based on the truthiness of the bound value. A `*src` directive
fills a template outlet from a view URL, captured child nodes, or fallback
content.

Each `*list`, `*for`, and `*if` template must contain exactly one root element;
whitespace and comments are allowed. Wrap multiple elements in a container.
Invalid templates throw an error. This applies to HTML and SVG; `*src` fallback
content can have multiple roots.

Use a unique, stable key for list items that can change or move. Equal unkeyed
values render separately and match by occurrence. Duplicate explicit keys also
match by occurrence and emit a warning because their intended identity is
ambiguous.

Inline SVG supports `$` attribute and text bindings and `@` events, for example
`<circle $cx="x" $r="radius" @click="select">`. Static SVG classes are
preserved by `$class`. SVG `<template>` elements support `*for`, `*list`, and
`*if`; `*src` is not supported inside SVG yet. SVG links use `$href`, not
`$xlink:href`. SVG `$style`
replaces the element's style attribute with the bound value.

## Reactivity

data-wrapper does not track individual property reads. Instead, each component
runtime re-reads the bindings that are currently connected to the DOM whenever a
flush runs. That makes the model explicit: change state inside an `action()`
wrapper, or call `flush()` manually after a change that happens outside an
action. A binding updates when the value it reads changes by `Object.is`, so
reassign arrays and objects rather than mutating them (`todos = [...todos, x]`,
not `todos.push(x)`) — React's rule.

```js
import { action, flush } from 'data-wrapper';

export let todos = [];

export const addTodo = action(task => {
    todos = [...todos, { id: Date.now(), task, done: false }];
});

setTimeout(() => {
    todos = todos.filter(todo => !todo.done);
    flush();
}, 1000);
```

`action(fn)` returns a wrapped function that schedules a flush after the call
returns. If the wrapped function returns a Promise, another flush runs after the
Promise settles. `action({ add, remove })` wraps each function in an object, and
`action(action(fn))` returns the already wrapped function.

Flushes are global across active component runtimes. If one component imports an
action-wrapped writer from another module, calling that writer will update every
mounted component that reads the affected exports.

## Events

An `@event` binding runs an action as the event's default action. When the
native event fires, data-wrapper dispatches a bubbling, cancelable
`CustomEvent` named after the action from the element, then calls the action
with it, unless a listener above called `preventDefault()`. The action name
resolves like any binding, so `@click="./toggle"` calls a row item's function.
If the name doesn't resolve to a function, the event is still dispatched (a
signal for a parent to handle) and a console warning names the binding.

```html
<form @submit="save?prevent">
    <button>Save</button>
</form>
```

The supported event modifiers are query params:

| Modifier | Effect |
| --- | --- |
| `?prevent` | Calls `event.preventDefault()`. |
| `?stop` | Calls `event.stopPropagation()`. |
| `?immediate` | Calls `event.stopImmediatePropagation()`. |

Inside a `*list` row, the event detail includes the nearest row item at
`event.detail.item`. That is useful for actions such as remove, toggle, or edit:

```js
export const removeTodo = action(event => {
    const item = event.detail.item;
    todos = todos.filter(todo => todo.id !== item.id);
});
```

## Module Scope and Instances

Named exports live at module scope. If the same component module is mounted more
than once, those named exports are shared by every wrapper that imports the
module. That is the right default for shared application state such as theme,
auth, or a central collection.

```html
<!-- theme.html -->
<script type="module" data-module="@view/theme">
    import { action } from 'data-wrapper';

    export let theme = 'light';
    export const toggleTheme = action(() => {
        theme = theme === 'light' ? 'dark' : 'light';
    });
</script>

<button @click="toggleTheme">Toggle</button>
<output $text="theme"></output>
```

When a view needs per-wrapper state, export a default factory. The factory runs
once for each mounted wrapper and can return an object of instance bindings.
Instance bindings shadow named module exports with the same name.

```html
<!-- counter.html -->
<script type="module" data-module="@view/counter">
    import { action } from 'data-wrapper';

    export const label = 'Counter';

    export default ({ props }) => {
        let count = Number(props.start ?? 0);
        return {
            get count() { return count; },
            inc: action(() => { count += 1; }),
        };
    };
</script>

<h2 $text="label"></h2>
<button @click="inc">+1</button>
<output $text="count"></output>
```

```html
<data-wrapper src="counter.html?start=5"></data-wrapper>
<data-wrapper src="counter.html?start=20"></data-wrapper>
```

Each wrapper gets its own `count`, while `label` remains shared module state.

## Child Inputs

`src` query entries become factory `props`. A child wrapper resolves each entry
against the binding context where the child is mounted, then passes the resolved
values to the child's default factory.

```html
<data-wrapper src="card.html?customer&status=orderStatus"></data-wrapper>
```

The example above is equivalent to:

```html
<data-wrapper src="card.html?customer=customer&status=orderStatus"></data-wrapper>
```

If an input resolves to a parent binding, the prop is a stable function reader.
If no binding resolves, the prop is a static value, parsed with `JSON.parse`
when it can be (`start=5` is the number `5`; `theme=light` stays a string). Inputs are not automatically
added to the child's template binding namespace; the factory decides what to
expose.

```js
export default ({ props }) => ({
    customer: props.customer,
    status: props.status,
});
```

Inside `card.html`, `$text="customer/firstName"` reads the exposed instance
binding. `props.url` is reserved and always contains the full original `src`
string.

Two reserved cases behave differently from ordinary unresolved strings:
protocol-prefixed inputs such as `localStorage://key` are omitted, and missing
cross-wrapper inputs such as `//cart/total` warn and are omitted.

## Composition

Use `*src` when a loaded view needs an outlet. The directive resolves a normal
binding and fills the outlet based on the resolved value:

- a non-empty string loads another view at that position;
- captured child nodes are projected into the outlet;
- an empty or missing value renders the template body as fallback.

```html
<!-- host page -->
<data-wrapper src="layout.html?panel=/views/profile.html">
    <nav slot="nav">...</nav>
</data-wrapper>
```

```html
<!-- layout.html -->
<script type="module" data-module="@view/layout">
export default ({ props, slots }) => ({
    panel: props.panel,
    nav: slots.nav,
});
</script>

<template *src="nav"><p>No navigation supplied.</p></template>
<template *src="panel"><p>Choose a panel.</p></template>
```

The plain `slot` attribute is only a grouping key for captured light-DOM
children. The factory decides which captured groups become template bindings by
returning them.

## Binding Contexts

Bindings resolve lexically from the DOM location where they wake.

| Form | Meaning |
| --- | --- |
| `name` | Reads the nearest row that owns `name`, then outer rows, then the component instance or module. |
| `./name` | Reads the nearest row only. |
| `../name` | Reads the parent row only. Repeat as `../../name` for higher rows. |
| `/name` | Reads the component root scope and bypasses rows. |
| `//id/name` | Reads another loaded `<data-wrapper id="id">`, component root scope only. |

Protocol-prefixed forms such as `localStorage://key` are reserved for future
resolvers. They are inert today: no static fallback, no event dispatch, and no
child input value.

## Cross-Module Imports

`data-module` marks the component module in a view and gives it a stable import
name. Other component modules can import from that name just like they import
from any ES module.

```html
<!-- nav.html -->
<script type="module" data-module="@view/nav">
    import { action } from 'data-wrapper';

    export let open = false;
    export const toggle = action(() => { open = !open; });
</script>
```

```html
<!-- dashboard.html -->
<script type="module" data-module="@view/dashboard">
    import { open, toggle } from '@view/nav';

    export const navLabel = () => open ? 'Navigation open' : 'Navigation closed';
    export { toggle };
</script>

<button @click="toggle">Toggle nav</button>
<p $text="navLabel"></p>
```

This is the preferred channel for shared application state. ES module live
bindings preserve the connection between producer and consumer, and
`action()`/`flush()` keep every mounted runtime up to date.

## Formatters

Formatter params run left-to-right on `$` bindings and `*` directive sources.
Formatter arguments are static strings. A param that is neither a registered
formatter nor owned by the binding (`key` on `*list`, a directive's declared
`params`, `?prevent`/`?stop`/`?immediate` on `@`) throws.

```html
<span $text="name?trim&case=title"></span>
<span $text="price?currency=EUR"></span>
<template *list="orders?unique=id&sort=-createdAt"></template>
```

Built-ins: `default`, `bool`, `case`, `trim`, `truncate`, `count`, `join`,
`sort`, `unique`, `number`, `fixed`, `percent`, `currency`, `date`, `time`,
`datetime`, and `json`.

If formatter configuration needs to be reactive, use a computed export instead
of a formatter argument:

```js
export const sortedOrders = () => {
    return [...orders].sort((a, b) => a[sortKey].localeCompare(b[sortKey]));
};
```

## Cross-Wrapper Reads

Use ES module imports for shared application state, child inputs for
parent-to-child configuration, and DOM events for child-to-parent or outward
signals.

`//id/name` is the explicit cross-wrapper read escape hatch. It reads from the
component scope of the loaded wrapper with that DOM id.

```html
<data-wrapper id="orders" src="orders.html"></data-wrapper>
<data-wrapper src="orders-monitor.html"></data-wrapper>
```

```html
<!-- orders-monitor.html -->
<output $text="//orders/orderCount"></output>
```

Cross-wrapper reads do not inspect row scopes, dispatch actions, wait for
wrappers that load later, or retry after reload. A missing target or path warns
and leaves the binding untouched.

## Browser Support

data-wrapper runs on modern evergreen browsers with native ES modules, custom
elements, and import maps. The loader registers component modules through import
maps at runtime, and component code uses normal `import` syntax throughout.

For browsers without runtime import-map support, point the framework `<script>`
at [es-module-shims](https://github.com/guybedford/es-module-shims) with a
`data-shim-src` attribute. The shim loads only if native module resolution
actually fails, so native-capable browsers never download it.

```html
<script src="https://data-wrapper.org/dist/data-wrapper.min.js"
        data-shim-src="https://ga.jspm.io/npm:es-module-shims@2.8.1/dist/es-module-shims.js"
        data-shim-integrity="sha384-Ojz/JNsyOdkNfGWOlfhDmeq68SXcsoWSABV4yVQn8Wr/YaKJJTrZs5p2Zi39PWuL"></script>
```

A pinned CDN URL is the simplest option. Fill `data-shim-integrity` with the
trusted `sha384-...` hash for that exact shim file before publishing. If a
module fails to resolve and no shim is configured, the loader throws a clear
error telling you to add one.

## Known Limitations

The framework is still pre-1.0, and a few boundaries are intentional:

Cross-wrapper reads are read-only and load-order sensitive. Use module imports
for shared state when both components should participate in the same reactive
model.

View-module imports depend on registration order. A consumer can import from a
`data-module` name only after the producer view has been loaded and registered.
Use plain JavaScript modules plus a host import map for shared state that must be
available during first import.

Protocol-prefixed binding values such as `localStorage://key` are reserved for
future source resolvers. They are inert today.

There is no lifecycle hook matrix beyond the default factory and
`context.cleanup()`.

If loads overlap, only the latest request may replace a wrapper's content.
Disconnecting a wrapper cancels its pending load after the disconnect check;
moving it elsewhere in the same task preserves its instance and pending load.

For performance work, `bun run bench:local` runs a browser trend check against
the keyed table adapter in `benchmarks/js-framework-benchmark/`. Its results
are local diagnostics, not official cross-framework rankings.
`bun run bench:quick` or `bun run bench` runs the upstream keyed harness against
data-wrapper, React Hooks, and VanillaJS together, then refreshes the local
comparison snapshot at `site/data/benchmarks.json`. The first run prepares its
ignored development checkout automatically.

There is no SSR or hydration path. data-wrapper is client-rendered.

## Docs

The full documentation is a set of views in this repo at `site/views/docs/`,
mounted by `site/framework.html` alongside the showcase components they
describe. Run the dev server and open `/framework.html` in a browser:

```sh
bun install
bun run serve
# then open http://localhost:3000/framework.html
```

The docs use the same component-module pattern they document. Each section is a
`<data-wrapper>` over a single view file, with showcase components interleaved
so each concept is followed by a live example.

## Sections

| Section | View |
| --- | --- |
| Intro | `views/docs/intro.html` |
| Install | `views/docs/install.html` |
| Three tokens | `views/docs/tokens.html` |
| Module & factory | `views/docs/factory.html` |
| Cross-module imports | `views/docs/modules.html` |
| Composition | `views/docs/composition.html` |
| Directives | `views/docs/directives.html` |
| Binding contexts | `views/docs/contexts.html` |
| Events | `views/docs/events.html` |
| Reactivity model | `views/docs/reactivity.html` |
| Error handling | `views/docs/errors.html` |
| Formatters | `views/docs/formatters.html` |
| Known limitations | `views/docs/limitations.html` |
| Technical info | `info.html` and `views/info/*.html` |

## Project Layout

The repository has two public surfaces, and they are intentionally kept
separate:

`src/lib/` contains the framework source that builds to `dist/`. Until the
alpha release publishes it to npm, the build is served from
`https://data-wrapper.org/dist/`.

`site/` contains the public website that documents and showcases the framework.
It is served directly by `bun run serve` and by Cloudflare Pages. The deploy is
build-free: Pages should use `exit 0` as the build command and `site` as the
output directory. The site keeps its HTML views, CSS, JavaScript, icons, and
runtime copy of `dist/` together so the hosted version dogfoods the same
build-free workflow the library promotes.

```
site/
    index.html       landing page
    framework.html   framework documentation shell
    info.html        package and release information shell
    views/           documentation views and live showcase components
    assets/          public CSS and small site scripts
    state/           shared site state modules
    dist/            browser-ready data-wrapper files used by the site

src/lib/
    utils.ts       binding parser (pURL), path helpers, Registry, DOM helpers
    reactivity.ts  Cells, Scope, flush(), action()
    formatters.ts  ?param pipeline + built-in formatters
    bind.ts        $ writes: property/attribute, security sinks
    engine.ts      owner tree, resolve, wire, wake, DW_DIRECTIVES
    directives.ts  *list, *if, *src on the public directive API
    component.ts   ComponentRuntime (the module + instance Scope)
    element.ts     <data-wrapper> custom element + load()
    index.ts       public package entry + custom element registration
```

## License

MIT
