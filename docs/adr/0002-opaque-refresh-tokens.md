# 0002. Refresh tokens are opaque, stored hashed, and rotated

- **Status:** accepted
- **Date:** 2026-11-02
- **Deciders:** jessiicamaru

## Context

A session needs two things that pull against each other. Requests should be authorised without a
database lookup, and a session should be revocable: on logout, on a stolen token, or on a password
change ([#13](https://github.com/jessiicamaru/task-management/issues/13), [#21](https://github.com/jessiicamaru/task-management/issues/21)).

A self-contained JWT gives the first and not the second. Nothing can take back a signed token
before it expires, short of a denylist, which is a database lookup by another name. Long-lived JWTs
as refresh tokens would make every stolen token valid for days.

## Decision

Two tokens with different jobs:

- **Access token:** a JWT (HS256, 15 minutes), checked without the database. It cannot be revoked,
  so it is kept short.
- **Refresh token:** 32 random bytes, opaque, sent to the client once. Only its SHA-256 hash is
  stored, in `refresh_tokens`. Each use **rotates** it: the old row is revoked and points at its
  successor, and all of them share a `family_id`. Presenting an already-rotated token is treated as
  theft, and the whole family is revoked. A use claims the row atomically, so two concurrent
  refreshes cannot both rotate it.

## Consequences

- Logout and theft response work: revoking a family ends that device's session at its next
  refresh, at most 15 minutes later.
- A database dump does not hand out sessions: the stored values are hashes. SHA-256 rather than
  argon2 is deliberate. The input is 256 random bits, not a guessable password, so a slow hash adds
  nothing.
- **Clients must refresh once, not per request.** Three requests that hit an expired access token
  and each refresh would replay a rotated token and end the session. The web client deduplicates
  refreshes (`web/src/features/auth/refresh-dedupe.test.tsx` guards it), and any other client has
  to do the same.
- An access token stays valid after logout until it expires. That is the price of not checking the
  database on every request; shortening it costs more refreshes.
- `refresh_tokens` grows with every rotation. `npm run db:cleanup` removes rows expired for over 30
  days.
- Revisit if per-request revocation becomes a requirement (an admin "sign everyone out now"), which
  would need a server-side session check on every request.
