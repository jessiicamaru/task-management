# Architecture decision records

One file per decision that was not obvious, kept short. The point of an ADR is not to document what
the code does — the code does that — but to record **why** an option was chosen over the
alternatives, so that a future change to it is a decision rather than an accident.

Naming: `NNNN-short-slug.md`, numbered in the order they were decided. An ADR is never edited after
it is accepted; it is superseded by a later one that links back to it.

Use [0000-template.md](0000-template.md) as the starting point.

## Records

| ADR | Decision | Context |
| --- | --- | --- |
| [0001](0001-argon2id-password-hashing.md) | argon2id over bcrypt for password hashing | [#17](https://github.com/jessiicamaru/task-management/issues/17): memory-hard, no 72-byte truncation, prebuilt musl binary |
| [0002](0002-opaque-refresh-tokens.md) | Opaque, hashed, rotated refresh tokens over self-contained JWTs | [#13](https://github.com/jessiicamaru/task-management/issues/13), [#21](https://github.com/jessiicamaru/task-management/issues/21): a JWT cannot be revoked |
| [0003](0003-keyset-pagination.md) | Keyset over offset pagination | [#29](https://github.com/jessiicamaru/task-management/issues/29): `OFFSET` discards rows, and pages shift under the caller |
| [0004](0004-migrations-in-entrypoint.md) | Migrations run from the container entrypoint | [#40](https://github.com/jessiicamaru/task-management/issues/40): the free instance has no pre-deploy step |
| [0005](0005-not-found-for-non-members.md) | 404 rather than 403 for non-members | [#23](https://github.com/jessiicamaru/task-management/issues/23): a 403 confirms the resource exists |
| [0006](0006-postgres-tls-without-verification.md) | TLS to Render's PostgreSQL without certificate verification | [#10](https://github.com/jessiicamaru/task-management/issues/10), [#47](https://github.com/jessiicamaru/task-management/issues/47): Render's certificate does not chain to a trusted root |
| [0007](0007-typescript-server.md) | The API is TypeScript, compiled to `dist/` with `tsc` | [#75](https://github.com/jessiicamaru/task-management/issues/75): strict flags shared with `web/`, type-aware lint |
| [0008](0008-refresh-token-httponly-cookie.md) | The refresh token is a first-party HttpOnly cookie, behind a same-origin `/api` proxy | [#152](https://github.com/jessiicamaru/task-management/issues/152): script could read it from `localStorage`; two `onrender.com` hosts are two sites |
