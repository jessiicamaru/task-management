# Feature Specification: Task board with filters, sorting and pagination

**Feature Branch**: `014-task-board`

**Created**: 2026-11-10

**Status**: Draft

**Input**: User description: "Implement GitHub issue #59 (https://github.com/jessiicamaru/task-management/issues/59): feat(web): task board with filters, sorting and pagination — board (column per status) and list layouts, persisted; filter bar for status, priority, assignee (me/unassigned/member), due range and debounced search with an active-filter count and clear-all; filter state in the URL; cursor pagination with infinite scroll plus a load-more button; sort limited to the server allowlist; cards with badges, assignee, timezone-correct due date with an overdue treatment and comment count; drag-and-drop through the transition rules with a keyboard equivalent, optimistic with rollback; distinct empty states; per-column create."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See and narrow a project's tasks (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a project, **When** the board opens, **Then** a column per status loads independently, paginated by cursor.
2. **Given** filters, sort and layout, **When** the page reloads or the URL is shared, **Then** the same view appears.
3. **Given** typing in search, **Then** one request is made for the final text after ~300 ms, and an earlier response cannot overwrite a later one.
4. **Given** more tasks than a page, **When** scrolling or pressing "Load more", **Then** the next page appends with no duplicates or gaps.

### User Story 2 - Move work along (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a drag to a column the transition rules forbid, **Then** the drop is refused and no request is sent.
2. **Given** a permitted move, **Then** the card moves immediately; on a server error it returns and a toast names the reason and request id.
3. **Given** a keyboard user, **Then** the card's status control offers exactly the permitted targets.

### User Story 3 - Understand an empty board (Priority: P2)

**Acceptance Scenarios**:

1. **Given** a project with no tasks, **Then** "No tasks in this project yet" with a create action.
2. **Given** filters that match nothing, **Then** "No tasks match these filters" with clear-filters.

### Edge Cases

- Due dates render in the viewer's timezone; overdue is marked by an icon and a word, not colour alone.
- Searches under 2 characters are not sent (the API rejects them).
- Creating from a non-`todo` column: the API always creates `todo`, so a status change follows.

## Requirements *(mandatory)*

- **FR-001**: Board columns query per status; list layout is one query.
- **FR-002**: Filters, sort and layout live in the URL; layout also remembered in localStorage.
- **FR-003**: The client transition table equals the API's published table (tested against `server/openapi.json`).
- **FR-004**: Optimistic status moves snapshot and restore every cached list on error, with a toast.
- **FR-005**: The API exposes `commentCount` on tasks (server change in this feature) so cards can show it.

## Success Criteria *(mandatory)*

- **SC-001**: 0 requests for forbidden moves.
- **SC-002**: Filtered views reproducible from a URL, 100% of the time.

## Assumptions

- **Per-column queries** (correct with keyset pagination; 4 queries per board).
- **Native HTML5 drag-and-drop**, no library; the card's status `<select>` is the keyboard path.
- **Board is the default layout.** No virtualisation yet: worth adding past a few hundred cards per column.
- **Server additions**: `commentCount` (correlated count over `task_comments`) on every task read, and `info['x-task-status-transitions']` in the OpenAPI document. The SQL is not verified against a real PostgreSQL here.
- Web `Task`/`StatusBadge` types corrected: the API has `archived`, not `blocked`, and returns `assignee`/`createdBy` objects.
