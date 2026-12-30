# AI acceptance and recovery

Status: not accepted. Live AI is off everywhere. The owner fills in the acceptance record below before any live call, first on the test service and later separately for production. The rules are in [SECURITY.md](SECURITY.md).

## Evidence for the release gate

"Automated" means a test in CI. "Hosted" means a check by a person on the test service, with a date in the record below.

| Requirement | Automated evidence | Hosted check |
| --- | --- | --- |
| Sign-in, sign-out, expiry and invalid tokens | `auth`, `google-oidc` and `postgres-session-store` tests | A1 |
| Users without beta access, signed-out users, revoked users and other origins cannot reach a provider | `ai-routes` tests, with zero provider calls | A2, A3 |
| Beta testers can use the mock within the limits | `ai-routes` and `ai-usage` tests | A4, A5 |
| Forged roles and sessions are refused | `auth` and `ai-routes` tests | – |
| Simultaneous requests cannot pass a quota or the budget | `ai-usage` tests against PostgreSQL | – |
| Request size, output limit, timeout and provider failures | `ai-routes` tests | – |
| Refusal when sessions, permissions or limits cannot be read | `ai-routes` tests | – |
| Emergency stop | `ai-usage` and `ai-routes` tests | A6 |
| The runtime role cannot change limits or usage | `test-auth-database` tests and the check in each production deployment | – |
| Production and test are separate | `test-auth-settings` tests, fixed service and database names | A7 |
| Logs hold no prompts, music or secrets | `ai-routes` tests for AI errors | A8 |
| Frontend review: XSS, CSRF, CORS, redirects, session storage, CSP, dependencies | `content-security-policy`, `frame-guard` and `server` tests, and the [review of 2026-12-30](SECURITY.md#frontend-review-2026-12-30) | A9 |
| Limits of the live provider, with its own key and budget for test | None. No live provider exists. | Open |

## Hosted checks with the mock

Deploy the reviewed commit to the test service. Turn the switch on with `prepare-test-runtime.yml` and `operation=enable-ai`. Afterwards turn it off with `disable-ai`.

- **A1.** Sign in and out with an invited account. An account that is not invited is refused.
- **A2.** Without beta access, the studio shows neither **AI edit** nor **Describe a song**. A direct request to `/api/v1/edit` from the browser console answers 403.
- **A3.** Grant beta access and reload. Revoke it while the studio is open, and ask for a proposal. The studio says that the account has no access.
- **A4.** With beta access, **Describe a song** and **AI edit** give proposals. **Administration** shows the requests: one for a song and three for an edit.
- **A5.** Ask for edits five times within a minute. The studio says that there were too many versions in a minute.
- **A6.** Choose **Stop AI** in **Administration**. The next proposal is refused, also in a studio that was already open. No button turns AI on again.
- **A7.** The test session does not sign in to `aeontune.com`, and AI requests to `api.aeontune.com` answer 503.
- **A8.** The Render logs of the test hold no prompts, notes, emails, cookies or keys.
- **A9.** With the browser console open, sign in, import a project, play it, record or import audio, export MIDI and ask for a proposal. The console shows no Content Security Policy message. Repeat in Safari and Firefox.

## Acceptance record

| Date | Commit | Environment | Checks | Result | Approved by |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

## Recovery

### Stop AI

Use the first one that works. Each refuses new requests at once. Requests that are already running may finish, at most 45 seconds later.

1. **Stop AI** in **Administration**.
2. SQL as the database owner: `UPDATE public.ai_limits SET enabled = false;`. On the test database, `operation=disable-ai` does the same.
3. When a live provider exists: revoke its key in the provider's console. This also ends the misuse of a leaked key.

### After a stop

1. Find the cause before anything else. **Administration** shows the cost of the month by account.
2. Fix it as below.
3. Turn AI on as the database owner: `UPDATE public.ai_limits SET enabled = true;`. No administrator can do this in the studio.

| Situation | What to do |
| --- | --- |
| One account uses too much | Revoke its beta access or block its sign-in. Both apply to its next request. |
| An administrator account is taken over | Another administrator revokes its administrator permission and then blocks its sign-in. Check beta access of all accounts. The account could stop AI but not start it or raise a limit. |
| A provider key has leaked | Stop AI and revoke the key at the provider. Compare the provider's bill with **Administration**, because calls outside AeonTune are not counted. Add a new key only after the leak is closed. |
| The bill is higher than the counted cost | Stop AI. The prices or the input bound in the code are wrong. Correct them before starting again. |
| The counted cost is higher than the bill | Expected after failures, because an unknown cost counts as the highest possible one. The database owner can raise the month's limit if the bill allows it. |
| The budget is used up | Requests are refused until the next UTC month. Raise `monthly_cost_micros` only with the owner's approval. |
| "Too many AI requests are running" does not end | Unfinished requests stop counting after a minute. If it continues, look for a lot of traffic in **Administration**. |
| The database is down | AI requests are refused, and sign-in does not work either. Nothing to do for AI. |
| The database was restored from a backup | Usage after the backup is lost. Keep AI off until the cost of the month is compared with the provider's bill. |
