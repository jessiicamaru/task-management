---

description: "Task list for the task board (issue #59)"
---

# Tasks: Task board with filters, sorting and pagination

- [X] T001 Server: `commentCount` on task reads (`server/src/modules/tasks/tasks.repository.ts`, schema, OpenAPI); `x-task-status-transitions` in `server/src/openapi/document.ts`; regenerate `server/openapi.json`
- [X] T002 Web types: `web/src/lib/api-types.ts` Task/Comment match the API; `StatusBadge` uses `archived`
- [X] T003 [US1] `web/src/features/tasks/{transitions,format,filters,tasks-api}.ts`
- [X] T004 [US1] `TaskCard`, `TaskColumn`, `TaskListView`, `LoadMore`, `FilterBar`, `CreateTaskDialog`, `TasksBoardPage`; route `/projects/:projectId/tasks`; link from the project page
- [X] T005 [US2] Drop targets gated by `canTransition`; optimistic move with snapshot/restore and toast; keyboard status control
- [X] T006 [US3] Distinct empty states
- [X] T007 Tests: contract table vs `server/openapi.json`, URL filters, timezones, board flows (`web/src/test/api-mock.ts` helper)
- [X] T008 lint, typecheck, format, test, build (web and server)
