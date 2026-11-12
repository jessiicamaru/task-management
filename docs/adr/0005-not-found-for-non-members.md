# 0005. Non-members get 404, not 403

- **Status:** accepted
- **Date:** 2026-11-02
- **Deciders:** jessiicamaru

## Context

A user asks for a project, task or comment in a project they do not belong to ([#23](https://github.com/jessiicamaru/task-management/issues/23)). HTTP offers
403 Forbidden, which is literally true. But a 403 confirms the resource **exists**: anyone with an
account could walk UUIDs and learn which ones are real, and from their counts and timing learn
about other teams.

## Decision

Membership is checked first, and a caller who is not a member gets exactly the response a
non-existent resource would: `404 not_found`, with the same message. 403 is used only for a member
whose role is too low for the action, such as a viewer trying to edit, because that member already
knows the resource exists.

The check is `requireProjectRole` on project routes, plus the membership join that every task and
comment query makes, so a task in someone else's project is not found rather than forbidden.

## Consequences

- No route reveals whether an id exists to someone outside its project. The authorization matrix
  (`server/tests/db/api/authorization-matrix.test.ts`) asserts 404 for a non-member on every
  project-, task- and comment-scoped endpoint, and fails when a new endpoint has no row in it.
- The web client cannot distinguish "deleted" from "you were removed from the project" on a 404, and
  shows one treatment for both. Error copy for 404 never mentions permissions.
- Support is harder: a user who says "I get not found" may have been removed. The request id in the
  error (#7) is what makes it traceable in the logs.
- **A new endpoint has to decide its rule explicitly.** Returning 403 for a missing membership is
  the natural mistake, and the matrix test is what catches it.
- Revisit only if resources become discoverable on purpose, such as public projects.
