# Research

## R1 — Generator

- **Decision**: `@asteasolutions/zod-to-openapi@9` (peers zod ^4); components via `registry.register(name, schema)`, no `extendZodWithOpenApi` needed.

## R2 — Route table in Express 5

- **Probe**: router@2 layers keep no mount path (`layer.path` is undefined until a request matches).
- **Decision**: the test spies on `Router` prototype `get/post/patch/delete/use` while `createApiRouter()` runs and rebuilds full paths from the mounts.

## R3 — Response schemas vs service types

- **Decision**: zod response schemas beside each module; `expectTypeOf<Dto>().toEqualTypeOf<z.output<typeof schema>>()` in a test file covered by `tsc --noEmit`, so a type change without a schema change fails the type check.

## R4 — Drift check

- **Decision**: commit `server/openapi.json`; a test deep-compares it with `buildOpenApiDocument()`. CI (#41) runs tests, which closes the "changing a zod schema without regenerating fails CI" criterion.
