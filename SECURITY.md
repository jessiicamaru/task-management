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

## Known gaps

What this project does **not** do yet. Listed so that nobody relies on it, and so that a report
about one of these is a known limitation rather than a surprise.

- **No email verification.** Registration accepts any address that is well formed; the account
  works immediately. Someone can register with an address they do not own.
- **No password reset.** A forgotten password cannot be recovered; there is no reset flow.
- **No "sign out everywhere".** Logout revokes the current device's refresh token family only.
  There is no endpoint that ends every session of a user.
- **An access token outlives logout** by up to 15 minutes: it is a JWT checked without the database
  ([ADR 0002](docs/adr/0002-opaque-refresh-tokens.md)).
- **Rate limiting is per instance.** The limiters keep their counts in memory: with two instances,
  a caller gets twice the attempts, and a restart resets the counts. Login failures are limited per
  account and address (10 per 15 minutes) and per address (50), so a shared network is not locked
  out by one person, but a slow guess spread across many addresses is not stopped.
- **The database certificate is not verified.** TLS to Render's PostgreSQL encrypts but does not
  authenticate the server ([ADR 0006](docs/adr/0006-postgres-tls-without-verification.md)).
- **The web app keeps the refresh token in `localStorage`**, so a script injected into the page
  could read it. React escapes rendered content, and nothing renders raw HTML, but it is not an
  `HttpOnly` cookie.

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
