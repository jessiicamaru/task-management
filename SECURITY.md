# Security policy

## Reporting a vulnerability

Please do **not** open a public issue. Report it privately through GitHub:
**Security → Report a vulnerability** on this repository. Include what is affected, how to reproduce
it, and the impact you expect.

You will get an acknowledgement within 3 working days and an assessment within 10. A confirmed issue
is fixed on `main`, the published image is rebuilt, and the advisory is published once a fix is
deployed. Credit is given unless you ask otherwise.

There is no bug bounty. This is a course project; please test only against your own local copy
(`docker compose up`), never against a deployment you do not own.

## What runs automatically

| Check | Where | Fails on |
| --- | --- | --- |
| `npm audit` (server, web) | `ci / audit` on every PR | high or critical advisories not in `.github/audit-allowlist.json` |
| Trivy image scan | `ci / docker` on every PR | fixable HIGH/CRITICAL in the image; results in the Security tab |
| gitleaks | `ci / secrets` on every PR | a secret in the new commits (`.gitleaks.toml`) |
| CodeQL | `codeql` on PRs to main, and weekly | reported in the Security tab |
| Dependabot | monthly | one grouped PR per ecosystem: npm minor and patch, Docker base images, Actions; no npm or image majors |

## Accepting a finding

A gate that blocks every pull request on something nobody can fix gets turned off, so accepting a
finding is allowed. It is a decision, written down:

- **npm:** add the advisory to `.github/audit-allowlist.json` with `id` (GHSA), `package`, `reason`,
  `added` and `expires`. An expired entry fails the job until someone reviews it.
- **Image:** add the CVE to `.trivyignore`, with a comment giving the reason, the date and a review
  date. Unfixable findings are already ignored (`--ignore-unfixed`).

Either change needs a reviewer who reads the reason. Dependabot pull requests are never merged
automatically: a compromised release would otherwise merge itself.

## A secret was committed

Rotate it first. Removing it from the history comes second, because it has already been exposed.
The production values that matter here are `JWT_SECRET` (rotating it signs everyone out) and the
database password (rotate it in Render, which updates `DATABASE_URL`).
