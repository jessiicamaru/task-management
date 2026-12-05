# 0008. The refresh token is a first-party HttpOnly cookie, behind a same-origin /api proxy

- **Status:** accepted
- **Date:** 2026-12-05
- **Deciders:** jessiicamaru

## Context

The API returned the refresh token in the login and refresh response bodies, and the web app kept
it in `localStorage` ([#152](https://github.com/jessiicamaru/task-management/issues/152)). It is a
7-day credential that mints access tokens. Any script running on the page could read it: an XSS bug,
or a compromised npm dependency in the bundle. The attacker could then refresh from their own
machine until the family was revoked. Rotation and reuse detection
([ADR 0002](0002-opaque-refresh-tokens.md)) limit the damage, but they do not stop the theft.

An `HttpOnly` cookie cannot be read by script. The hard part is where the cookie lives. The web app
(`task-management-web-j4mh.onrender.com`) and the API (`task-management-api-0k2n.onrender.com`) are
two sites, because `onrender.com` is on the Public Suffix List. A cookie the API sets for itself is
a third-party cookie from the page's point of view. Safari blocks those, and Firefox partitions them.
A session that survives a reload in Chrome but not in Safari would be worse than the bug.

Alternatives considered:

- **Cross-site cookie with `SameSite=None; Secure`** (and `Partitioned`). It works in Chrome today.
  It depends on each browser's third-party cookie policy, which keeps tightening, and it was never
  tested in Safari.
- **One custom domain** (`app.example.com` + `api.example.com`). Same-site, so `SameSite=Strict`
  works. It needs a domain this project does not own.
- **Proxy `/api/*` through the static site.** The browser talks only to the site's origin, so the
  cookie is first-party. It was unverified whether a Render static-site rewrite can proxy to an
  external URL. #161 measured it: it does, POST bodies and response headers included.

## Decision

The API sets the refresh token as `tm_refresh`: `HttpOnly; SameSite=Strict; Path=/api/v1/auth`,
`Secure` in production, and `Max-Age` equal to `JWT_REFRESH_TTL`. Login and refresh set it, and
refresh and logout read it. Logout and any refused refresh clear it. No response body contains the
refresh token, and the request body is not read for it.

In production the static site rewrites `/api/*` to the API (`render.yaml`). The UI's
`VITE_API_URL` is the site's own URL, and the CSP's `connect-src` is `'self'` alone.

Login, refresh and logout refuse any `Origin` not in `CORS_ORIGINS` with
`403 origin_not_allowed`. `SameSite=Strict` is the first defence against cross-site requests; the
Origin check is the second, for any path where SameSite does not hold.

Transition: sessions stored by the previous build are dropped. Everyone signs in once more. There
are no real users yet, so returning the token in both places for one release was not worth the
complexity.

## Consequences

- **What it buys.** Script on the page can no longer take the refresh token away. XSS can still act
  as the user while the page is open: it can call the API, including refresh, through the browser.
  It cannot read the token or carry it off. `localStorage` holds only `tm_session`, a hint that a
  session may exist, so a visitor who never signed in does not send a refresh that can only fail.
- **One origin in the browser.** There is no CORS preflight on the UI's requests, and one
  `connect-src`. Every API call takes one more hop (Cloudflare, then Render's egress, then the API).
  The cost was not measured as significant against the free plan's cold start.
- **The API must find the caller behind the proxy.** The rewrite adds three hops to
  `X-Forwarded-For`. `trust proxy = 1` made `req.ip` Render's load balancer for every request, both
  directly and through the proxy. `TRUST_PROXY` now lists the networks in front of the API, which
  are Cloudflare's published ranges and Render's egress block (#47, #163). If those ranges change,
  the list must follow. Until it does, the rate limiters key on the unknown hop.
- **Cross-tab refresh still needs the lock** (#138). The cookie is shared between tabs just as
  `localStorage` was, so two tabs refreshing at once would replay one token.
- **Local development is two origins on one site** (`localhost:5173` → `localhost:3000`). There
  `SameSite=Strict` holds, and the client sends `credentials: 'include'` on the auth calls.
  `Secure` is off: the API is plain http there, and so are the tests.
- **API clients other than the browser** (curl, the smoke test) receive the cookie like any other.
  They send it back as a `Cookie` header. The body no longer works for that.
- **Worth revisiting** if the project gets its own domain. Then the API could live at
  `api.<domain>` with the same `SameSite=Strict` cookie, and the proxy hop would go.
