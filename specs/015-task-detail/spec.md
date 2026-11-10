# Feature Specification: Task detail with editing, status transitions and assignment

**Feature Branch**: `015-task-detail`

**Created**: 2026-11-10

**Status**: Draft

**Input**: User description: "Implement GitHub issue #60 (https://github.com/jessiicamaru/task-management/issues/60): feat(web): task detail with editing, status transitions and assignment — /projects/:projectId/tasks/:taskId as a drawer (desktop) / full page (mobile) route; title, description, status, priority, assignee, due date, created by, timestamps, completedAt read-only; status control from the shared transition table; assignee picker of members + unassigned; send only changed fields, null clears; inline save with pending state and rollback; 409 rendered as a conflict with the current value and reapply; delete behind confirmation; every mutation invalidates task and board."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Open and edit a task in place (Priority: P1)

1. **Given** a card, **When** clicked, **Then** the drawer opens at a linkable URL; the back button closes it.
2. **Given** an edit to one field, **Then** only that field is sent; clearing the due date sends `null`.
3. **Given** a save, **Then** the value shows immediately, and is rolled back with a toast if rejected.

### User Story 2 - Only valid choices (Priority: P1)

1. **Given** the status control, **Then** it offers only the permitted transitions (shared table).
2. **Given** the assignee picker, **Then** it lists project members plus "Unassigned".
3. **Given** `completedAt`, **Then** it is read-only and updates when the status reaches `done`.

### User Story 3 - Conflicts and deletion (Priority: P2)

1. **Given** a 409, **Then** a conflict message shows the current value with "Reapply my change"; nothing is resent automatically.
2. **Given** delete, **Then** a confirmation mentions comments; on success the drawer closes and the card disappears.

## Requirements *(mandatory)*

- **FR-001**: The drawer is a nested route under the board.
- **FR-002**: Per-field saves through the field's endpoint (`/status`, `/assignee` or `PATCH /tasks/:id`).
- **FR-003**: Optimistic detail update with snapshot/restore; server result synced into every cached list.
- **FR-004**: Description is plain text, rendered escaped (no HTML).

## Success Criteria *(mandatory)*

- **SC-001**: 0 untouched fields sent on any save.
- **SC-002**: 0 silent overwrites on conflict.

## Assumptions

- **Plain text description** (no markdown renderer, so no sanitiser to get wrong).
- **Explicit per-field saves**, not autosave: title on blur/Enter, selects on change, description with Save/Cancel.
- **No activity history**: the API has no status-history table.
- Deletion is offered to owner/admin/member (the server refuses viewers).
- The API's 409 arises only when the status changed concurrently (the update is conditional on the status read).
