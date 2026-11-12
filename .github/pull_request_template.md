## Summary

<!-- What this changes and why, for someone who has not read the issue. Lead with the effect. -->

Closes #

## What changed

<!-- Group by area, not by file; delete the lines this PR does not touch. -->

- **API** (`server/`):
- **Database**:
- **Web** (`web/`):
- **Infra** (Docker, workflows, Render):

## Verification

<!-- What you actually ran. "not run" is an honest answer; a missing row is not. -->

| Check | Result |
| --- | --- |
| `npm run verify` (lint, typecheck, format, tests, structure) | |
| `npm run migrate:roundtrip` (only when a migration changed) | |
| Manual check (screen, request, command) | |

## Environment changes

<!-- Every new or renamed variable, set in the same PR in: server/.env.example,
docker-compose.yml, render.yaml (or the Render dashboard for `sync: false`), and GitHub secrets if
CI needs it. Delete this section if there are none. -->

## Checklist

- [ ] The title is a Conventional Commit (`<type>(<scope>): …`); it becomes the merge commit.
- [ ] `npm run verify` passes locally.
- [ ] A migration, if any, is new (never an edit) and backward compatible with the previous image.
- [ ] New environment variables are in every place listed above.
- [ ] Docs changed with the behaviour (README, `docs/`, an ADR for a non-obvious decision).
