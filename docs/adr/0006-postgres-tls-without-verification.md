# 0006. TLS to Render's PostgreSQL without certificate verification

- **Status:** accepted
- **Date:** 2026-10-27
- **Deciders:** jessiicamaru

## Context

Render's managed PostgreSQL is reached over TLS when connecting from outside its private network
([#10](https://github.com/jessiicamaru/task-management/issues/10), [#47](https://github.com/jessiicamaru/task-management/issues/47)). Its certificate does not chain to a root that the
container's system store trusts, so `node-postgres` with full verification refuses to connect.
The options:

- **Encrypt without verifying** (`rejectUnauthorized: false`), which is what Render documents.
- **Pin Render's CA**: download it and pass it as `ca:`, which verifies properly but is one more
  file to rotate when Render changes it.
- **No TLS**, which is acceptable only on a private network.

## Decision

With `DATABASE_SSL=true`, the pool connects with `ssl: { rejectUnauthorized: false }`
(`server/src/db/pool.ts`). The blueprint (`render.yaml`) uses the database's **internal** URL, a
private hostname inside Render's network, and still turns TLS on. In production the app refuses to
boot when `DATABASE_URL` points at a public, dotted host and `DATABASE_SSL` is off.

## Consequences

- Traffic is encrypted, so a passive observer sees nothing.
- **An active attacker who can intercept the connection could impersonate the database**, because
  its certificate is not checked. On the internal URL, that attacker would have to be inside
  Render's network already. On the external URL, this is a real gap.
- The review tooling flags `rejectUnauthorized: false` wherever it appears. This record, and the
  comment next to the line, are the answer to that flag; removing the comment invites someone to
  "fix" it into a broken connection.
- The boot check stops the worst mistake: a public database URL with TLS off.
- Revisit by pinning the CA (`ca:` in the pool, the certificate in the image or an environment
  variable) when connecting over the external URL becomes normal, or when strict verification is
  required.
