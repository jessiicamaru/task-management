# Feature Specification: Task comments

**Feature Branch**: `016-task-comments`

**Created**: 2026-11-10

**Status**: Draft

**Input**: User description: "Implement GitHub issue #61 (https://github.com/jessiicamaru/task-management/issues/61): feat(web): task comments — section in the task drawer, oldest first with cursor pagination and a composer; author, relative time with absolute on hover, body, edited marker; permissions from can(): author edits/deletes own, admin deletes but never edits others; optimistic post that keeps failed comments with retry; Ctrl/Cmd+Enter, counter near 5000, draft per task, whitespace rejected; body rendered as escaped text; delete with confirmation, inline edit with cancel; board card count invalidated on post and delete."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Discuss a task (Priority: P1)

1. **Given** a post, **Then** it shows at once as sending, then becomes the server's version.
2. **Given** a failed post, **Then** the text stays on screen with Retry; it is never lost.
3. **Given** a whitespace-only body, **Then** nothing is sent.

### User Story 2 - Exactly the permitted actions (Priority: P1)

1. Author: edit and delete own. Owner/admin: delete (not edit) others'. Member: neither on others'. Viewer: read only.

### User Story 3 - Safe and consistent (Priority: P2)

1. `<img src=x onerror=alert(1)>` renders as literal text.
2. An edited comment shows the marker.
3. The board card's comment count follows posts and deletes.

## Requirements *(mandatory)*

- **FR-001**: `can()` gains `comment:create|edit|delete`, mirroring the API.
- **FR-002**: Post/edit/delete update the thread cache; post/delete invalidate the task and board lists.
- **FR-003**: No `dangerouslySetInnerHTML`; bodies are plain text.

## Success Criteria *(mandatory)*

- **SC-001**: 0 typed comments lost on a failed post.
- **SC-002**: 0 actions offered that the API would refuse.

## Assumptions

- **Refetch on focus, no polling**; real-time is out of scope.
- **Hard delete, no tombstone**, as the API does.
- **No @mentions** (would change the stored format).
- Drafts are kept per task in memory while the app is open (not persisted).
