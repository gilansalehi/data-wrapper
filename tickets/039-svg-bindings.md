# 039: Inline SVG bindings

## Goal

Support data-wrapper bindings and events on inline SVG so applications can
build interactive diagrams and charts using the existing authoring model.
Target 0.1.0; keep the HTML behavior and the no-build development workflow.

## Current behavior and history

Originally, `wakeNodes` skipped SVG descendants, so bindings and events on inline
SVG were never wired. It stops traversing at child data-wrapper hosts for a different
reason: the parent wires the host, while the child owns its own subtree.
The timer prototype hit the SVG limitation and used HTML and CSS as a workaround;
the old branch did not implement SVG support. No Safari-specific SVG blocker
is recorded. The current `bind` code already avoids assigning to getter-only
properties, but SVG class values, attribute case, and namespaces still need
explicit handling and browser verification.

## Proposed contract

- SVG elements nested in an HTML view accept `$` and `@` bindings, including
  on the `<svg>` root. Updates, events, scope resolution, cleanup, and nested
  data-wrapper ownership follow the existing model.
- SVG geometry and presentation bindings write attributes when SVG exposes
  animated or read-only properties; `$text` writes text content. Preserve
  static classes when `$class` updates, as for HTML. Define behavior for
  `$style` explicitly and test it in browsers.
- Preserve SVG's case-sensitive attribute names, including `viewBox` and
  `preserveAspectRatio`, despite HTML parsing of binding attribute names.
  Inventory and document the supported mapping; test ordinary lowercase and
  hyphenated attributes as well.
- Apply the existing raw-HTML, event-handler, and URL protections to SVG. Use
  plain `href` for the initial contract; decide explicitly whether to support
  legacy namespaced `xlink:href`, including namespace-aware setting and URL
  validation. Never silently bypass the URL policy.
- Do not claim structural directives inside SVG work until their markup and
  namespace behavior is proven. Existing `*for`, `*list`, `*if`, and `*src`
  assume an HTML `<template>` with `.content`; test actual HTML parser output
  in a browser before choosing how SVG blocks should be authored and cloned.
  Preserve SVG namespace, keyed identity, context, and cleanup in the selected
  design. Decide and document how `foreignObject` and nested wrappers behave.

## Implementation sequence

1. **Complete:** the browser fixture in `tests/browser/svg-parser.pw.ts`
   confirms SVG namespace, folded binding attribute names, native event
   dispatch, and HTML inside `foreignObject`. A `<template>` directly inside
   SVG is an SVG element with ordinary children, not an HTML template and has
   no `.content`; a template inside `foreignObject` uses HTML semantics.
   Chromium, Firefox, and Playwright WebKit passed these checks; this is not
   a standalone Safari test.

   For `*for` and `*if`, retain the existing `<template>` authoring syntax.
   Treat the SVG-namespace template as a framework-managed prototype: detach
   its children from the live view, use an anchor in its place, and clone SVG
   children without changing their namespace. Keep HTML templates on their
   existing path. Ensure the walker does not wire the detached prototype's
   descendants prematurely. Test actual rendering and lifecycle in step 4;
   native SVG `<template>` does not supply HTML template semantics for us.
   `*src` can produce HTML wrappers or projected nodes, so its SVG behavior
   needs an explicit separate decision rather than assuming it is covered.
2. **Complete:** update `wakeNodes` to traverse SVG while retaining child-wrapper ownership.
   Extend the existing binding path with namespace-aware SVG writes rather than
   introducing a separate renderer unless the fixture demonstrates a need.
   SVG template structural directives and legacy `$xlink:href` fail explicitly;
   `$href` uses the normal URL policy.
3. **Complete:** implement and test attributes, text, class, style, events, URL safeguards,
   updates, unmount and rewake. Check both programmatic SVG and inline HTML
   parsing, including `foreignObject`. SVG `$style` replaces the style attribute;
   tests cover event cancellation, reattachment, nested wrapper scope, raw-HTML
   and handler sinks, and unsafe URL updates. The browser fixture passes in
   Chromium, Firefox, and Playwright WebKit (with a fixture import shim).
4. **Complete:** SVG `*for`, `*list`, and `*if` use detached SVG template
   contents as prototypes. Tests cover namespace, list identity and reorder,
   nested conditionals, toggling, and cleanup. SVG `*src` remains unsupported
   with an explicit error; its HTML-wrapper and projection behavior needs a
   separate design.
5. Update README, the limitations page, agent-facing documentation, and
   architecture notes. Build and sync the site bundle; include a small example.

## Verification

- Contract tests cover initial and changed values, static class preservation,
  event delivery, URL safety, cleanup, child-wrapper boundaries, and any
  supported structural directives. Keep existing HTML tests green.
- Real-browser tests cover actual parsed inline SVG, case-sensitive names,
  animated properties, and namespaces in Chromium, Firefox, and WebKit where
  available. WebKit is useful coverage, but is not a substitute for a Safari
  check. Report browsers actually tested.
- Verify the built site artifact as well as source-driven tests. Measure bundle
  size and compare the existing performance checks if runtime paths change.

## Done when

An inline SVG example can bind geometry and labels, change classes, and respond
to an event through the documented API; supported structural cases have
browser-tested semantics; security and lifecycle checks pass; docs accurately
state any remaining limits.
