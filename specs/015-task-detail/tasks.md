---

description: "Task list for task detail (issue #60)"
---

# Tasks: Task detail

- [X] T001 `web/src/features/tasks/tasks-api.ts`: `useTask`, `useUpdateTask` (per-field, optimistic, 409 surfaced), `useDeleteTask`, `syncTaskIntoLists`
- [X] T002 `web/src/features/tasks/TaskDrawer.tsx`: drawer route, fields, status/assignee controls, conflict banner, delete confirmation
- [X] T003 Route `/projects/:projectId/tasks/:taskId` nested under the board (`web/src/app/router.tsx`)
- [X] T004 Tests: route + back, transitions, members-only picker, only-dirty-field, null clear, 409 conflict, completedAt, delete
- [X] T005 lint, typecheck, format, test, build
