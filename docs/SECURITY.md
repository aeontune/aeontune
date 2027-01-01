# Security and beta access requirements

Status: mandatory owner decision, Google sign-in enabled in production for verified Google accounts and on the test service for invited testers. No live OpenAI requests until the security release gate is met in both frontend and backend. Applies to every environment with real provider credentials; mock tests are permitted.

## Access policy

| Capability | Signed out | Signed in | Approved beta tester |
| --- | --- | --- | --- |
| Content pages and sign-in | Yes | Yes | Yes |
| Non-AI composition, editing, playback, native project storage and MIDI export | No | Yes | Yes |
| AI generation, AI edits and other AI operations | No | No | Yes, after release gate and explicit enablement |

The table is for the hosted workspace. The [desktop versions](adr/0037-offline-desktop-and-sign-in.md) are in development: there everything but AI works without an account or a network, and AI needs the same sign-in, beta grant and release gate as here. Their sign-in is not built yet.

Administrator permission is separate from beta access. Beta access is granted and revoked by the owner; users cannot self-enroll. Google login alone does not grant AI access. No shared access token or provider key entered into the frontend. The hosted app must require sign-in for the workspace. Client-side code remains downloadable and local processing is not a security boundary; enforce all server-side privileges at the API.

## Authentication

0.1.6 implements the Google OIDC adapter using openid-client 6.9.1. 0.1.7 adds a PostgreSQL-backed session store and migration. CI mocks the Google discovery, token and JWKS endpoints and uses a disposable PostgreSQL instance to exercise real database behavior. The test API authorizes the reviewed Pages preview for the approved test sign-in trial. The test server requires a verified email on the configured allowlist before writing a user or session. It checks the allowlist again when using a stored session and bounds Google sign-in requests. Production sign-in requires `AUTH_PRODUCTION_ENABLED=true` on the production Render service. Only verified Google identities can register, and test credentials stay scoped to the test service.

The adapter discovers Google at `https://accounts.google.com` and uses authorization code flow with S256 PKCE, state and nonce. It requires an RS256 ID token and verifies the signature against the provider's JWKS along with issuer, audience, expiry and nonce. It requires a verified email and uses the Google subject as the stable account key. If email is used for invitation, bind approval to the verified subject. Server-managed session cookies are host-only, Secure, HttpOnly and SameSite=Lax. Sessions expire, rotate on login and are revoked on logout, which checks the frontend Origin. The API deletes expired sessions and login transactions at startup and hourly while it runs. Reads reject expired records regardless of cleanup. Keep credentials and session tokens out of URLs and logs. Suppress OAuth callback query strings in any infrastructure access logs before activation.

Production frontend origin is https://aeontune.com. GitHub Pages redirects www to it. API hosts are https://api.aeontune.com and https://api-test.aeontune.com. Isolate OAuth clients, callback URLs, session stores and access grants across environments. Session cookies carry random opaque identifiers and the store uses their SHA-256 digests, so this design needs no `SESSION_SECRET`. Credentialed CORS is limited to the configured frontend origin. No production secrets in previews. Test sessions must not authorize production. Prevent open redirects and OAuth callback abuse.

## Authorization and cost protection

The `auth_user_access` table stores independent administrator and service OpenAI key grants keyed by the verified Google subject. A missing row grants neither permission. The optional access router reads the signed-in user’s grants at `GET /api/v1/access`. The existing `aiBeta` field and beta endpoint represent permission to use the service key. User-supplied keys will require sign-in and the shared AI safeguards, with no service-key grant or fallback to the service key. See #27, #33 and #34 for the planned credential flows.

The account console supports sign-out, a paginated list of previously signed-in users and exact email search. The server requires the exact frontend Origin and a valid session on administrator endpoints. The database verifies the administrator grant. Administrator assignment goes through a restricted database function. The runtime cannot directly write the administrator column. An administrator cannot change their own administrator grant or block another administrator. Demote a different administrator before blocking sign-in, and restore sign-in before promoting a blocked account. Bootstrap the first administrator with the database operator after their first verified login.

Content pages show the sign-in state in the header. They contact the session endpoint only if a marker in browser storage says that someone has signed in on that browser. The marker holds no identity and grants no access.

Blocking sign-in revokes all current sessions in the same transaction. Session reads and new sessions check the blocked account state. Restoring sign-in requires a fresh session. The active PR preview starts a top-level navigation to the test API. The API callback sets a host-only test session cookie and returns to the fixed, reviewed PR path. The preview fetches the test session with credentials after confirming it matches the configured PR.

The production entry point leaves these routes unavailable until `AUTH_PRODUCTION_ENABLED=true` is set on the production Render service. Beta entitlement is distinct from provider availability. The compose endpoint continues to return HTTP 503 for all users.

Every AI request must be authenticated and checked server-side for current beta entitlement, environment enablement, quotas and request validation before invoking a provider. Deny by default (401 unauthenticated, 403 authenticated without permission, 503 disabled, 429 quota exceeded). Client displays features based on server-reported capabilities; hiding a button does not enforce authorization. Recheck revoked permissions on subsequent requests. Use durable access grants and usage accounting (see below); per-user and global limits, concurrent request cap, request size, output token limit, timeouts, monthly cost limits and a server-side emergency off switch. Fail closed if policy or usage storage is unavailable. Separate provider projects, keys and budgets; never expose keys to browser. Do not rely on CORS, provider budget or client logic alone.

Usage accounting and limits are in PostgreSQL ([ADR 0005](adr/0005-ai-usage-limits.md)). `claim_ai_usage` checks the emergency switch, the current grant and block state, the user's requests in a UTC day and in a minute, the running requests and the monthly budget, and reserves the highest possible cost, all in one step. `settle_ai_usage` records the real cost. Every version of an edit is a request of its own. The runtime role can only call the functions. It cannot read or change the limits or the usage. An error from the store refuses the request. The switch is off after the migration. Turning it on does not enable a live provider.

The edit and song routes check each hosted request in this order, and the provider is called only after all of them:

1. A provider exists (503). Production has none.
2. The Origin is the frontend (403), the session is valid (401) and the account has beta access (403). The body is not read before this.
3. The body is within its size limit (413) and valid (400).
4. `claim_ai_usage` reserves the highest cost of the request (429 for limits of the user and running requests, 503 for the switch, the budget and the cost of one request). It checks the permission again.

Refusals carry a `reason`, and 429 answers have `Retry-After`. The highest cost comes from the price of the model, an upper bound of the input tokens and the output limit: 16,000 tokens for an edit and 1,200 for a song (proposed). Each provider must pass the output limit on. An answer over it is refused. After the call the route settles the claim with the reported tokens, or with the whole reservation if they are unknown. Errors of the provider and the body parser are not logged, because they can quote prompts.

| Limit | Value chosen by the owner or proposed |
| --- | --- |
| Requests of a user in a UTC day | 60 (owner, 2026-12-29) |
| Cost of all requests in a UTC month | 20 USD (owner, 2026-12-29) |
| Requests of a user in a minute | 12 (proposed) |
| Running requests of a user, and of all users | 6 and 12 (proposed) |
| Highest cost of one request | 0.20 USD (proposed) |

**Administration** shows an active administrator the usage and cost of the month and the emergency stop. `ai_usage_report` returns them, with at most 50 accounts, and the runtime role still cannot read the tables. An active administrator can stop AI with `stop_ai`. Only the database owner can turn it on again or change a limit, so a stolen administrator session cannot raise the budget.

## Frontend and data

Review XSS, dependency integrity, unsafe HTML, CSP and security headers for static hosting (document GitHub Pages header constraints and mitigation; change hosting if necessary). Restrict third-party scripts and connections. Namespace local projects by authenticated subject and prevent accidental display after switching accounts; browser storage is not protected from local device access. Explain data sent to AI providers, retention and deletion. Keep sensitive data out of analytics, errors and logs. Use HTTPS and explicit CORS origin allowlists. Publish PR code only on `https://previews.aeontune.com`. The test API allows credentialed requests only from that origin. Any script served there shares the test origin, so preview publication remains restricted to eligible same-repository PRs and invited testers. Verify the removal of preview scripts from the production origin before issuing production sessions. Live AI remains hard-disabled. Preview manifests and successful CI are not proof of safe browser code; only trusted same-repository contributors may publish.

The production site loads one third-party script, Umami page view analytics from `https://cloud.umami.is`, which reports to `https://gateway.umami.is`. Only the content site loads it. The app loads no script of another party, because such a script would run with the privileges of a signed-in visitor, an administrator included. The build adds it only with `PUBLIC_LANDING=true` and a `UMAMI_WEBSITE_ID`, and it runs only on `aeontune.com`. It receives the page address without its query string, title, referrer, language and screen size. Do not send account details or project content as events. The script runs with the page's privileges and is updated by Umami, so a pinned integrity hash is not used. The content security policy below allows its two hosts on content pages only. The public [privacy page](../site/src/content/pages/privacy.md) describes the analytics, account data and cookies to visitors. Update it with any change to what is collected, stored or shared.

### Content security policy

GitHub Pages sends no response headers of ours. So each built page carries its policy in a `<meta http-equiv="Content-Security-Policy">` element before its first script and style sheet. `shared/content-security-policy.ts` defines the policy for the app and the content site, and its tests refuse `unsafe-inline`, `unsafe-eval`, wildcards and plain HTTP sources. Astro adds the hash of the one inline script of the content pages. The dev servers have no policy, because they need inline scripts and a socket.

| Directive | Allows |
| --- | --- |
| `default-src` | Nothing. Frames, objects, workers, manifests and, in the app, media elements are refused. |
| `script-src` | Files of the site and, on content pages with analytics, `https://cloud.umami.is`. No inline script and no `eval`. The audio worklets are files of the site. The app also has `wasm-unsafe-eval`, which allows the WebAssembly of the instruments in `native/` and not `eval` of JavaScript ([ADR 0035](adr/0035-rust-instrument-cores.md)). CI builds that WebAssembly from its source and refuses a file that differs. |
| `style-src` | Style sheets of the site. Style attributes in markup are refused. React sets styles through the style object of an element, which the policy leaves alone. |
| `media-src` | On content pages only: the samples of the Instruments page, from the site itself. The app has none. |
| `connect-src` | The site, the API of the build, `data:` and, on content pages with analytics, `https://gateway.umami.is`. The bundle holds the drum samples as data URLs, and the studio reads them with `fetch`. |
| `img-src`, `font-src` | Files of the site |
| `base-uri`, `form-action` | Nothing |

A new source of scripts, styles, images, fonts or connections needs a change of the policy in the same PR. Open a build, not the dev server, and look for Content Security Policy messages in the browser console.

A browser ignores `frame-ancestors`, `report-uri` and `sandbox` in a meta element. Two things follow:

- Nobody is told of a violation. It shows only in the console of the visitor.
- No header forbids framing. The app therefore refuses to start inside a frame (`client/frame-guard.ts`). A browser does not send the `SameSite=Lax` session cookie from a frame on another site in any case. A page on another `aeontune.com` host, such as a preview, counts as the same site, and the check in the app is what stops it. Content pages can still be framed. Their only action is **Sign out**.

`aeontune.com` also sends no `Strict-Transport-Security` header. Hosting that sends our headers would close these gaps.

### API response headers

Every answer of the API has `X-Content-Type-Options: nosniff`, `Strict-Transport-Security: max-age=31536000`, `Cross-Origin-Resource-Policy: same-site` and `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`. Only the local server that also serves the frontend leaves the policy to the pages.

### Frontend review, 2026-12-30

A review of the code of version 0.1.76 for the release gate below. "Open" needs later work.

| Area | Finding | State |
| --- | --- | --- |
| XSS and unsafe HTML | The app has no `dangerouslySetInnerHTML`, `innerHTML`, `eval` or script made from text. The content layout uses `set:html` only for the header and footer, which the build renders from fixed values. Names in projects and imported files are shown as text. Download names keep letters, digits, `-` and `_` only. | Passed |
| CSRF | Sign-out and the administrator and AI routes need the exact frontend Origin, and a request without one is refused. Hosts below `aeontune.com` are one site, so `SameSite=Lax` alone does not stop a preview page. The Origin check does. | Passed |
| CORS | Origins come from a fixed list. Only the frontend origin gets credentials. Answers vary by Origin. | Passed |
| Redirects | Sign-in goes to `accounts.google.com` only and returns to the fixed frontend origin and the reviewed path only. No address from a request is followed. | Passed |
| Session and browser storage | The session is an opaque `__Host-` cookie that scripts cannot read. `localStorage` holds a sign-in marker, the layout of the workspace, the choice of the sound engine and the names of MIDI ports. Projects are stored by account. The sound of audio tracks is not, as [Foundation](FOUNDATION.md) says, and it stays on the device after sign-out. | Passed, with the known limit |
| Secrets | The built files hold the address of the API and, on content pages, the Umami website ID, which are public. A search found no credentials. | Passed |
| Dependencies | All packages in the lockfile come from the npm registry with an integrity hash, and CI installs with `npm ci`. `npm audit` reported one moderate issue in `minimatch`, which only the linter uses. It is updated, and the audit is clean. | Passed |
| Build pipeline | The workflows use GitHub's own actions only, by version tag and not by commit hash. | Open, low |
| Policy and headers | The pages had no content security policy, and the API sent no security headers. Both are added, as above. | Fixed |
| Framing | No header can forbid it on GitHub Pages. The app checks it itself. | Fixed for the app |
| Analytics script | The Umami script also ran in the app, for a signed-in administrator too, with the privileges of the page and without an integrity hash. A changed script from its host could have called the API as the visitor. The owner decided on 2026-12-30 to leave it out of the app. Content pages keep it. Their only request with the session is the session check and **Sign out**. | Fixed for the app |

Checked in a Chromium browser with a build: the content pages and, in the studio, import of an example song, playback with samples and audio worklets, the assistant with the test generator and the track settings gave no violation, while an inline script, a style attribute and a connection to another host were refused. Not checked: Safari and Firefox, recording and import of audio, file downloads, and the hosted preview with sign-in (check A9 in the acceptance record).

## Mandatory pre-AI release gate

The evidence, the hosted checks and the recovery steps are in [AI_ACCEPTANCE.md](AI_ACCEPTANCE.md).

- Google login, logout, session expiry and invalid-token rejection work in deployed test environment.
- Ordinary authenticated users can use all available non-AI features but receive 403 on direct AI API calls; unapproved, signed-out, revoked and cross-environment requests cannot reach provider.
- Approved users can use mock AI; attempts to bypass UI, forge roles, replay invalid credentials, exceed quotas or abuse sessions are rejected.
- Review frontend XSS, CSRF, CORS, redirects, session storage, dependency audit, secrets handling and production/test isolation. Verify logs do not disclose secrets.
- Verify provider usage limits, request size, concurrency, timeout, global emergency disable, and zero provider calls for denied requests.
- Owner approves documented test evidence and enables live AI explicitly, first on test with separate limited key. Production follows only after separate acceptance.

Until then the Foundation prototype must report AI unavailable and reject compose requests regardless of any configured key or legacy access token. No hidden environment-variable bypass. A test generator without network calls offers edits and song plans in two places. `AI_MOCK=true` enables it in local development without sign-in. The test service offers it to signed-in beta testers behind all the checks above, once the database owner has turned on the switch of the test database. The server refuses to start with the test generator and hosted sign-in unless it has a reviewed preview path, permissions and AI limits, so production cannot offer it. Neither way can enable a live provider. Local offline development is permitted; do not publish unauthenticated workspace as a beta. Do not use real OpenAI credentials in CI.
