# Ticket 032: One owner tree

Step 2 of `architecture.md` §5. Closes G4 and G5; G6 moves to step 3 (it needs
the public directive API).

**Roles:** implementation and tests — Claude. Running tests — the user.

## Contract (I4)

A binding context is both a name scope and a lifetime owner. Its `unsubs`
list holds everything it owns: subscriptions, listeners, DOM it inserted, and
the disposers of its child contexts. Disposing a context disposes its whole
subtree; disposing a child first unregisters it from the parent. The root
owner's list is `wrapper._unsubs` (factory cleanups included).

There are three context kinds: root (`rootContext`), row (one per `*list`
item, owns its node), and block (one per `*if`/`*src` mount, owns its nodes).

## Status (2026-10-20)

**Done.** 79 tests green (user, 2026-10-20).

- `engine.ts` — `ownedContext(parent, scope)` replaces `childContext` and
  `blockContext`. Rows carry `ctx` + `dispose` instead of `unsubs`.
  `mountBlock` is the one insert-and-own path for `*if` and `*src`;
  `outletNodes` picks what `*src` projects. `unwire` empties its list before
  running it, so a child disposer that unregisters itself can't make the loop
  skip a sibling.
- `*list` keeps its rows in its own closure. `wrapper._listCache`, the
  `ListCache` type, the extra row walk in `unwake`, and the empty-list
  special case are gone.
- New test: `core.test.ts` "sibling *list templates in one container keep
  their own rows" — fails on the old code (the two lists shared one cache and
  deleted each other's rows), passes now.
- `testing.md` and two test-file comments no longer mention `_listCache`.

No docs change: none of the removed structures were public.

## Commands (user)

```sh
bun run review
bun run build && bun run site:sync
```
