# typo

This branch (`binolabs`) is a modified version of
[Monkeytype](https://github.com/monkeytypegame/monkeytype), copyright Miodec
and the Monkeytype contributors. It is distributed under the
[GNU General Public License v3.0](LICENSE), the same license as upstream.

It is hosted at https://typo.binolabs.com. That site serves this branch,
and its complete corresponding source is this repository:
https://github.com/mabino/monkeytype/tree/binolabs

"Monkeytype" and its logo belong to the upstream project. This build is not
affiliated with or endorsed by it, and is renamed "typo" so it is not
mistaken for the official site.

## Modifications (GPL-3.0 §5(a))

Modified by Michael Bino, starting 2026-11-11. Changes from upstream:

- **Accounts via binolabs SSO, not Firebase.** Built without Firebase or
  reCAPTCHA. Sign-in is the binolabs single sign-on (Google, via
  auth.binolabs.com, limited to binolabs members). The gateway checks the
  session on every `/api/` request and passes the member's email in
  `X-Binolabs-SSO-Email` (blank for everyone else); the backend
  (`BINOLABS_SSO_EMAIL_HEADER`, `backend/src/utils/binolabs-sso.ts`) trusts
  that header instead of Firebase tokens and derives a stable uid from the
  email. Email/password and GitHub sign-in, email changes, password resets,
  verification emails and the sign-up captcha are disabled; Ape keys are
  off. The frontend (`frontend/src/ts/binolabs-sso.ts`) asks
  `/api/binolabs/session` who is signed in; without that backend it falls
  back to the frontend-only mode (no accounts, `/api/` answered with 503 by
  the static image). Signing out of typo is local and keeps the shared
  binolabs session. Results, personal bests, profiles, XP and the all-time,
  daily (English time 15/60) and weekly XP leaderboards are enabled by
  `docker/binolabs/backend-configuration.json`. The service worker never
  caches `/api/`.
- **No third-party services.** Sentry, Google Analytics, ad networks, the
  merch banner, server PSAs, GitHub release checks (and the footer version
  button) and the cookie-consent modal are disabled in code,
  and `docker/binolabs/nginx.conf` sets a `'self'`-only Content-Security-Policy
  as a backstop. Search indexing is off (`robots.txt`, `X-Robots-Tag`).
- **Branding.** Renamed to "typo" in the header, page title and PWA
  manifest. Adds a `binolabs` theme, which is the default. Ads default to off.
- **Credits.** The footer links to binolabs, this source, upstream Monkeytype,
  and this notice. The About page says it is a modified build and keeps the
  upstream credits.
- **Packaging.** `docker/binolabs/` holds the static nginx image
  (`Dockerfile`) and the API image (`backend.Dockerfile`, read-only root,
  version and server configuration baked in). The API must only be reachable
  through the binolabs gateway, which is what makes its identity header
  trustworthy.
