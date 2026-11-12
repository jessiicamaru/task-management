# 0001. Passwords are hashed with argon2id

- **Status:** accepted
- **Date:** 2026-10-27
- **Deciders:** jessiicamaru

## Context

The API stores a hash of each user's password, and a leaked database is the case the hash exists
for. The choice was between bcrypt, the long-time default, and argon2id, the winner of the Password
Hashing Competition and OWASP's first recommendation ([#17](https://github.com/jessiicamaru/task-management/issues/17)).

- **bcrypt** is CPU-hard only, so GPUs and ASICs attack it cheaply. It silently truncates passwords
  at 72 bytes, so two long passphrases sharing a prefix hash the same.
- **argon2id** is memory-hard, which is what makes parallel hardware expensive, and has no length
  truncation.

The constraint was the runtime image: Alpine Linux, which uses musl rather than glibc. The
`argon2` package compiles a native addon at install time, which needs a toolchain in the build stage
and breaks on musl in subtle ways. `@node-rs/argon2` ships prebuilt binaries per platform,
including `linux-x64-musl`, so nothing compiles.

## Decision

Passwords are hashed with argon2id through `@node-rs/argon2`, with OWASP's parameters: 19 MiB of
memory, 2 iterations, 1 lane (`server/src/modules/auth/password.ts`). A login whose stored hash has
weaker parameters re-hashes the password with the current ones.

## Consequences

- A login costs about 19 MiB of memory for the length of one hash. On a 512 MB instance a burst of
  logins is bounded by memory, not CPU. The auth rate limiter (10 failures per 15 minutes per IP)
  is part of what keeps that safe.
- An unknown email still verifies against a fixed dummy hash (`dummyVerify`), so a login costs the
  same whether or not the account exists. Removing it reopens account enumeration by timing.
- Raising the parameters later needs no migration: old hashes upgrade on the next successful login.
  Lowering them is a security decision, not a tuning one.
- The base image must keep a platform `@node-rs/argon2` has a prebuilt binary for. Moving off
  x64/arm64 Linux, or to an unusual libc, means checking that first; the image smoke test (#42)
  registers and logs in, so a missing binary fails CI.
- Revisit when OWASP's recommendation changes, or if login latency on the deployed instance proves
  too high under real load.
