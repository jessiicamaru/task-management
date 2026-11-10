---

description: "Task list for the OpenAPI reference (issue #32)"
---

# Tasks: OpenAPI 3.1 reference served by the API

**Input**: Design documents from `specs/013-openapi-docs/`

## Phase 1: Setup

- [ ] T001 Install `@asteasolutions/zod-to-openapi`, `swagger-ui-express`; dev `@types/swagger-ui-express`, `@redocly/cli`
- [ ] T002 Add `API_DOCS_ENABLED` (boolean, default true) to `server/src/config/env.ts`, `.env.example`, env tests

## Phase 2: User Story 1 - Complete reference (Priority: P1) 🎯 MVP

- [ ] T003 [US1] Response schemas beside each module (auth, projects, tasks, comments); shared `Error` and pagination envelope in `server/src/openapi/components.ts`
- [ ] T004 [US1] `server/src/openapi/document.ts`: registry, bearerAuth, every path with params/body/responses and per-endpoint error codes; descriptions per FR-005
- [ ] T005 [US1] `server/tests/unit/openapi.types.test.ts`: response schemas type-equal to service return types
- [ ] T006 [US1] `server/tests/integration/openapi.test.ts`: route table ↔ spec paths both ways; every error response refs `Error`; public endpoints have `security: []`

## Phase 3: User Story 2 - Swagger UI (Priority: P1)

- [ ] T007 [US2] `server/src/openapi/router.ts`: `/openapi.json` and `/docs`, mounted in `server/src/routes/index.ts` when enabled; CSP checked
- [ ] T008 [US2] Tests: JSON served; docs HTML served; disabled flag → 404; manual browser check (no CSP errors, Authorize works)

## Phase 4: User Story 3 - No drift (Priority: P2)

- [ ] T009 [US3] `server/scripts/generate-openapi.ts` + `openapi:generate`, `openapi:lint` scripts; commit `server/openapi.json`; test comparing committed vs generated

## Phase 5: Polish

- [ ] T010 README API section; `redocly lint` clean; typecheck, lint, format, tests
