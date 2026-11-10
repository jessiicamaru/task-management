# Feature Specification: Loading, empty and error states with optimistic update discipline

**Feature Branch**: `017-loading-error-states`

**Created**: 2026-11-10

**Status**: Draft

**Input**: User description: "Implement GitHub issue #62 (https://github.com/jessiicamaru/task-management/issues/62): feat(web): loading, empty and error states with optimistic update discipline — skeletons after ~200 ms and a waking-up message after ~10 s; EmptyState for none-yet / no-matches / not-visible; one ApiError renderer per status (401 redirect once, 403 role, 404 without permissions, 409, 422 toFormErrors, 429 Retry-After, 5xx/network retry + copyable requestId); root and per-route error boundaries; toasts with reason and request id; documented optimistic pattern; offline banner; dev-only fault injector."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Waiting never looks broken (Priority: P1)

1. **Given** a fast response, **Then** no skeleton flashes.
2. **Given** a load past 10 s, **Then** "the server is waking up" appears.

### User Story 2 - Every failure explains itself (Priority: P1)

1. **Given** each status in the table, **Then** its own treatment renders, with a copyable request id when there is one.
2. **Given** three concurrent 401s, **Then** one sign-in redirect.
3. **Given** a render crash, **Then** a reload screen, not a white page.

### User Story 3 - Offline and optimistic changes (Priority: P2)

1. **Given** offline, **Then** a banner; on reconnect it goes away without a reload.
2. **Given** a failed optimistic mutation, **Then** the previous UI is restored and a toast names the reason.

## Requirements *(mandatory)*

- **FR-001**: `DelayedLoading` / `useLoadingPhase` (200 ms, 10 s).
- **FR-002**: `ApiErrorView` / `describeError` implement the status table; `RequestId` is copyable.
- **FR-003**: 401s from any query or mutation go through `session-expiry` (once per episode) → session cleared → `/login` with a "session ended" notice.
- **FR-004**: Root `ErrorBoundary` plus `errorElement` on every route group.
- **FR-005**: Error toasts persist until dismissed and use `role="alert"`.
- **FR-006**: `OfflineBanner` from TanStack's `onlineManager` and paused mutations.
- **FR-007**: Dev-only fault injector in the API client, with a selector panel.
- **FR-008**: `ApiError` carries `retryAfter`; network failures become `ApiError` with status 0.

## Success Criteria *(mandatory)*

- **SC-001**: 100% of list/detail screens render the error treatment (tested per screen).
- **SC-002**: 1 redirect for N concurrent 401s.

## Assumptions

- **Skeletons for content regions, spinners for actions** (buttons' `loading`).
- **A 401 mid-session** clears the session and shows "Your session ended" on sign-in; the destination is preserved through the existing `from` state.
- **Toasts**: success/info auto-dismiss after 6 s; errors never auto-dismiss.
- The fault injector skips `/auth/*`, so it cannot lock the developer out.
- **Not verifiable here**: real cold starts and the fault injector against signed-in screens (no PostgreSQL, so no sign-in). The treatments were checked visually on `/dev/ui` in a real browser, and the offline banner with real `offline`/`online` events.
