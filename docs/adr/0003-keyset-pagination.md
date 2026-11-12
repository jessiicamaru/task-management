# 0003. Lists are paged with a keyset cursor, not an offset

- **Status:** accepted
- **Date:** 2026-11-03
- **Deciders:** jessiicamaru

## Context

Projects, tasks and comments are listed a page at a time ([#29](https://github.com/jessiicamaru/task-management/issues/29)). The common approach,
`LIMIT 20 OFFSET 40`, has two problems:

- PostgreSQL still reads and discards every skipped row, so page 50 costs fifty pages of work.
- Pages shift under the caller. A task created while someone pages through the board pushes a row
  from page 1 onto page 2, so it is seen twice, or a deletion means one is never seen.

## Decision

Lists are ordered by the sort column and then `id`, so the order is total. A page ends with a
`nextCursor`: an opaque base64url encoding of that pair for the last row. The next page asks for
rows after it with a row comparison, `(sort_column, id) > ($value, $id)`, which an index on the
same columns serves directly. The client never sees or builds an offset.

The shared code is `server/src/db/keyset.ts`. Two details in it were bugs that tests found (#35):

- The cursor carries the sort value **as PostgreSQL prints it** (`column::text`). A JavaScript
  `Date` keeps milliseconds while PostgreSQL keeps microseconds, so rows written in the same
  millisecond fell between pages.
- A nullable sort column (`dueDate`) needs the NULL tail handled explicitly. A row comparison
  against NULL is NULL, so those rows silently vanished after the first page.

## Consequences

- Every page costs the same, and paging stays correct while rows are added or removed:
  `tests/db/api/task-listing.test.ts` pages 500 tasks under every sort, with inserts in between.
- There is no "jump to page 7" and no total page count. `includeTotal=true` runs a separate count
  when a client needs it.
- A new sortable column needs an index that ends in `id`, a mapping in the repository, and its
  NULL handling decided. A sort without its index works, just slowly.
- Cursors are opaque and may change format. An old cursor is ignored and the list restarts from the
  top, which is acceptable for a UI that pages forward only.
- Revisit only for a screen that genuinely needs random access to page N, and then for that screen
  alone.
