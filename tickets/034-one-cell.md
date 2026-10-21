# Ticket 034: One cell

Step 4 of `architecture.md` §5. Closes G8.

**Roles:** implementation and tests — Claude. Running tests — the user.

## Contract (I3)

Everything observable is a cell: a named value with subscribers, re-read on
flush and published only on an `Object.is` change. A component runtime and a
`*list` row are both cell sets; they differ only in the reader (instance →
module lookup vs. `readPath(row.item, path)`). One answer to "when does my DOM
update": on a flush, where the value changed.

Observable consequences:

- A row field changed in place (`items[0].label = 'b'` in an action) updates
  on the next flush. Before, rows only changed when the list itself
  republished.
- `row.update(item)` writes only the fields that differ. Before, it
  republished every field, which reset a user-edited `$value` input to an
  equal value. (Migration scan: only the delisted Theme Studio binds row
  `$value`.)

## Status (2026-10-20)

**Done.** 85 tests green (user, 2026-10-20).

- `engine.ts` — new `Cells` class (`subscribe`, `flush`, `clear`;
  `Cells.live` is the set `flush()` visits). A set is live while anything
  subscribes to it, so disposing its bindings is its whole teardown. Rows are
  `{ item, cells }`; `update` = swap the item + flush that row. `RowState` and
  the unconditional republish are gone.
- `component.ts` — `ComponentRuntime` delegates to a `Cells`; `Output`,
  `outputs`, `station`, `ComponentRuntime.all`, and the runtime's own
  `subscribe`/`flush` methods are gone. Global `flush()` iterates
  `Cells.live`.
- Tests: two new in `core.test.ts` (in-place row field updates on flush; a row
  update leaves unchanged fields alone — both fail on the old code).
- Docs: `docs/reactivity.html` flush paragraph; `CLAUDE.md` framework
  analysis.

## Commands (user)

```sh
bun run review
bun run build && bun run site:sync
```

## Follow-up (2026-10-21)

- `Station`, `Subs`, `subscribe`, `publish` folded into `Cells`: a cell is
  now `{ read, value, subs }`, exactly as I3 states it.
- Decided (user): no shallow compare in `*list`. A computed list returns a new
  array each flush and reconciles, but an unchanged reconcile touches no DOM;
  React's rule (`Object.is`, reassign don't mutate) stands unmodified.
- New test: "a filtered computed list drops an item when its flag flips".
