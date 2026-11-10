# Plan

**Branch**: `013-openapi-docs` | **Spec**: [spec.md](spec.md)

## Summary

Response zod schemas beside each module, one registry building the 3.1 document, Swagger UI + JSON under `/api/v1`, committed spec with a drift test and a route-table test.

## Technical Context

TypeScript 6.0, express 5, zod 4.6, zod-to-openapi 9, swagger-ui-express 5.

## Constitution Check

Constitution is the unfilled template — nothing to check. New env var `API_DOCS_ENABLED` → `.env.example`; compose/Render not yet present. Pass.

## Project Structure

```text
server/src/openapi/{components,document,router}.ts
server/src/modules/*/*.schema.ts      # + response schemas
server/scripts/generate-openapi.ts
server/openapi.json
server/tests/integration/openapi.test.ts
server/tests/unit/openapi.types.test.ts
```
