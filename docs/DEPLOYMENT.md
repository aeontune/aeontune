# Deployment

Initial hosting: GitHub Pages for non-commercial development and two separate Render web services. The owner provisioned both services and confirmed successful deployments and all GET smoke endpoints for 0.1.0 on 2026-12-07. No provisioning or DNS changes are performed by the repository.

## Local development

Client 4200, API 4201, Astro 4202. The client port also serves the content site by proxying it from Astro. Use Node from .nvmrc and npm 10. Run npm ci after the verified lockfile is committed, then npm run dev. Combined mode uses npm run start:app. Docker is planned.

## Render services

| Setting | Production | Testing |
| --- | --- | --- |
| Name | aeontune-api | aeontune-api-test |
| Custom domain | api.aeontune.com | api-test.aeontune.com |
| Repository | aeontune/aeontune | aeontune/aeontune |
| Linked branch | main | main |
| Runtime | Node | Node |
| Region | Frankfurt | Frankfurt |
| Instance | Free initially | Free initially |
| Auto-deploy | Off | Off |
| Build command | npm ci --include=dev && npm run build:server | Same |
| Start command | npm start | Same |
| Health check | /health | /health |

render.yaml is a reference blueprint for new services. Do not use it to create duplicates of existing manually configured services. Keep environment variables and credentials separate. The test service must not have production credentials or data. Keep live AI disabled in both environments until the SECURITY.md release gate is met. Leave OPENAI_API_KEY and OPENAI_MODEL unset or remove previously configured keys until approval; a separate budget-limited test key is required for later live testing.

## Verify the production authentication runtime role

Run `npm run auth:db -- check-production-runtime` from the production API shell using the service's existing `DATABASE_URL`, or from an authorized operator environment with a runtime URL that uses verified TLS. The command connects as the runtime role, checks the expected database, grants and administrator function, and prints a result without credentials or account data. It does not modify grants or user data. PR CI checks both permitted and rejected grants against a disposable PostgreSQL instance. Keep the production credentials out of PR workflows.

## GitHub Actions settings

| Name | Type | Value |
| --- | --- | --- |
| API_URL | Variable | https://api.aeontune.com |
| API_TEST_URL | Variable | https://api-test.aeontune.com |
| UMAMI_WEBSITE_ID | Variable | Umami website ID for the content pages of the production frontend. Public in the built pages; without it the site is built without analytics. The app has no analytics |
| RENDER_SERVICE_ID | Variable | Production srv-... |
| RENDER_TEST_SERVICE_ID | Variable | Test srv-... |
| RENDER_API_KEY | Environment secret: render-management | Key authorized to read and deploy both services and resume/suspend the test service |
| PAGES_PREVIEWS_ENABLED | Variable | true to reconcile the isolated preview site automatically |
| PREVIEW_PUBLISH_TOKEN | `preview-publication` environment secret | Fine-grained token with Contents read/write for only `aeontune/aeontune-previews` |

Configure each service's NODE_VERSION (22.23.5) and ALLOWED_ORIGINS (production frontend is https://aeontune.com; GitHub Pages redirects www to it). PORT is injected by Render. OPENAI_API_KEY and OPENAI_MODEL are server-side only and remain unset pending the security release gate.

### Invited Google sign-in on the Render test service

The test service serves API and OAuth endpoints at `https://api-test.aeontune.com`. The workspace is the reviewed Pages preview at `https://previews.aeontune.com/pr-N/`. Test authentication only accepts requests from the preview origin. Production sign-in remains disabled.

1. Review the exact candidate PR commit and confirm CI for that SHA before adding credentials. Keep automatic Render deployments off and finish any running test deployment. If the deployed workflow predates enforcement of the commit pin, reserve an exclusive test window and prevent any other test deployment while the credentials are configured. Set the following variables directly on the Render test service, outside shared environment groups. Leave any environment groups free of these values.
   - The protected manual workflow manages `AUTH_TEST_REVIEWED_SHA` and `AUTH_TEST_PREVIEW_PR`.
   - `ALLOWED_EMAILS` with comma-separated complete Google account email addresses. Matching ignores case and surrounding whitespace, so partial addresses and domains cannot grant access.
   - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from the separate test OAuth client. Register its exact redirect URI as `https://api-test.aeontune.com/auth/google/callback` and invite the same accounts in Google Cloud if its OAuth application is in Testing mode.
   - `DATABASE_URL` using the dedicated test runtime role and `aeontune_testing`. Use the Render internal URL without query options and the grants below.
2. Keep the existing test Render build command `npm ci --include=dev && npm run build:server`, start command `npm start` and health check `/health`. The server build produces only the backend. Ensure request logs do not retain OAuth callback query strings. Save settings without triggering a deploy while the existing service still runs an earlier revision.
3. Dispatch **Deploy or suspend test API** from `main` with `operation=deploy`, the PR number and `expected_sha` equal to the full reviewed PR head SHA. For hosted sign-in, the workflow saves that SHA to Render immediately before deploying, after any requested migration. The workflow also writes the reviewed PR number as `AUTH_TEST_PREVIEW_PR`. The test callback returns the user to `app/` in the configured Pages preview. There is no separate per-PR Render configuration step. Enable `migrate_database` if the test database needs the candidate migrations. The workflow resumes a suspended test service. Open the test workspace, use an invited account, and verify sign-out. Verify an uninvited account cannot create a session. Production and live AI stay disabled.
4. Suspend the test service between test windows if needed. The workflow blocks other PR SHAs while sign-in settings exist. A changed candidate requires a fresh review, successful CI and authorization of the new head. Automatic runs cannot update the pin. The retired `AUTH_TEST_ENABLED` setting can be removed after the new code is deployed.

The v0.1.7 stores can be tested with a disposable PostgreSQL 17 database. Set `AUTH_TEST_DATABASE_URL` to its connection URL and run `npm test`. The database test creates and removes its own schema. Without this variable, the database-specific suite is skipped locally. CI supplies the connection to a disposable database automatically.

Before hosted activation, start with the `aeontune_testing` database. A future `aeontune_production` database can share its Render PostgreSQL instance. Revoke the default `PUBLIC` connection grant on each application database and grant access to the appropriate migration and runtime roles. Keep the migration credentials separate from the backend credentials. Establish backups and schedule expiry cleanup with `PostgresSessionStore.purgeExpired()`.

To test a PR that changes the database, manually dispatch **Deploy or suspend test API** from `main` with `operation=deploy`, the PR number, its reviewed `expected_sha` and `migrate_database=true`. The workflow requires successful CI for that exact PR head, applies its SQL migrations to `aeontune_testing`, and then deploys the same commit to the test API. The trusted workflow and its migration runner come from `main`. Only numbered SQL files are fetched from the reviewed PR commit. The `render-management` environment must be restricted to `main`; it provides `DATABASE_URL_TESTING` only to the migration step. That secret must hold the external test URL and migration credentials. The command verifies remote TLS and rejects a production database name or Render service ID.

Store migration files in `server/migrations/` with unique four-digit prefixes, for example `0002-add-user-role.sql`. The runner owns the transaction. Add new files in order and leave applied files unchanged. The shared test database records each file checksum. A PR that lacks or changes a migration already applied from another branch is rejected before deployment. Review a schema reconciliation separately before switching between divergent branches. Use disposable PostgreSQL in CI for isolated migration tests.

To run the same command directly from a machine that can reach the database, set `AUTH_MIGRATION_DATABASE_URL` for `npm run auth:db -- migrate`. The command defaults to the current checkout's `server/migrations/` directory. See the [Render testing skill](../.agents/skills/aeontune-render-testing/SKILL.md).

After migration, manually dispatch **Prepare test database runtime** from `main`. Its protected `render-management` job uses `DATABASE_URL_TESTING` and `RENDER_API_KEY` to validate the existing Render test service and database. It provisions the dedicated `aeontune_testing_render_runtime` login, verifies its grants using the generated credential, and updates the test service's existing internal `DATABASE_URL`. Run the usual reviewed PR deploy afterward to pick up the configuration. The role name is reserved for this workflow. A rerun verifies an already configured credential without rotating it. The workflow rejects a database host mismatch or any test role that can connect to `aeontune_production`.

The test runtime role needs these database permissions. For manual setup, use the actual runtime role name if it differs.

```sql
GRANT CONNECT ON DATABASE aeontune_testing TO aeontune_testing_app;
GRANT USAGE ON SCHEMA public TO aeontune_testing_app;
GRANT SELECT, INSERT, UPDATE ON public.auth_users TO aeontune_testing_app;
GRANT SELECT, INSERT, DELETE ON public.auth_login_transactions, public.auth_sessions TO aeontune_testing_app;
GRANT SELECT, INSERT (google_subject, ai_beta), UPDATE (ai_beta)
    ON public.auth_user_access TO aeontune_testing_app;
```

Set `DATABASE_URL` to the Render internal URL with test runtime credentials and run `npm run auth:db -- check` to verify access. The test entry point reads this URL only when invited sign-in is enabled. Migrations run separately before deployment. See [the storage ADR](adr/0002-postgresql-authentication-storage.md).

After the intended first administrator signs in to the test studio, set `ADMIN_EMAIL` in the protected GitHub `render-management` environment. Dispatch **Prepare test database runtime** from `main` with `operation=bootstrap-administrator`. It grants access only to the unique existing signed-in account that matches the configured address, keeps the address out of logs and stops if a different administrator already exists. Refresh the test studio after success. No Render config change or backend deployment is necessary.

The runtime cannot directly write the administrator column or delete access records. Migration 0003 grants the dedicated Render test role permission to execute the narrow administrator function in the test database. For alternative test runtime roles, grant EXECUTE on public.set_account_administrator(text, text, boolean) after applying the migration.

Migration 0004 adds the AI limits and usage. It grants its three functions to the dedicated Render runtime roles of both databases if they exist, and gives them no access to the tables. `prepare-runtime` grants the same to new roles. For other roles, grant EXECUTE on `claim_ai_usage(text, text, bigint, integer)`, `settle_ai_usage(uuid, bigint)` and `stop_ai(text)`. The runtime checks fail if the role can write to `ai_limits` or `ai_usage`. Migration 0005 adds `ai_usage_report(text)` for the administration page and grants it in the same way.

`npm run auth:db -- check` and the production check fail if the runtime role cannot call the AI functions. A production deployment then stops before the new version goes live. Fix it with the grant above.

To try the test generator on the test service, dispatch `prepare-test-runtime.yml` from `main` with `operation=enable-ai`, and `disable-ai` to turn it off. The operations change only the test database, and they do not enable a live provider. Testers also need beta access from an administrator.

The database owner changes limits with SQL, for example `UPDATE public.ai_limits SET user_daily_requests = 30;`. Set `enabled` to true only after the release gate in [SECURITY.md](SECURITY.md) and the owner's approval.

## Production database and deploy

A successful push CI run for the current `main` commit triggers **Deploy API**. Use manual dispatch from `main` for retries or to create the database. The `render-management` environment provides its `DATABASE_URL` secret only to the production database step. Use the external PostgreSQL URL whose database component is `aeontune_production`. This is a migration or operator credential. Supply a separate least-privilege runtime credential to the production web service when activating database access. The production API opens its runtime database connection when Google sign-in is enabled.

1. Select `operation=create-database` once. The command connects to the maintenance database with the production operator credential and creates `aeontune_production` on that instance. The role needs permission to create a database. The command removes `PUBLIC` access before allowing connections, and verifies the settings on repeat runs. This operation does not deploy the API. Configure backups and arrange separate runtime access before storing hosted user data.
2. Select `operation=deploy` to apply pending migrations from the checked-out `main` commit and deploy that exact API revision. An unchanged migration history is a no-op. A divergent history or a failed migration blocks the deployment. Review schema changes for compatibility with the currently running API.

## Production Google sign-in

1. Confirm production Pages contains no development previews. The production Google OAuth client must use `https://api.aeontune.com/auth/google/callback`. Store its client ID and secret on the production Render service. Accounts with verified Google email can register on first sign-in. If the Google consent screen restricts sign-in to test users, that restriction still applies.
2. Dispatch **Deploy API** from `main` with `operation=check-runtime`. The job verifies the exact Render service and reads its `DATABASE_URL` without logging it. It verifies the runtime credentials through the TLS endpoint for the same production database. The operation reads privileges without granting them. If it reports missing or excessive grants, dispatch `operation=prepare-runtime` from `main`. This prepares a dedicated runtime role and verifies its credentials before updating only the production Render service’s `DATABASE_URL`. Run `check-runtime` again after preparation. Both operations leave the Google sign-in setting unchanged. A deployment with production sign-in enabled also runs this check after migrations and before deploying.
3. After owner approval, set `AUTH_PRODUCTION_ENABLED=true` on the production Render service and run **Deploy API** with `operation=deploy`. Verify `/api/v1/session` reports login available and check real sign-in, return to `https://aeontune.com/app/`, and sign-out. To roll back, remove the flag and redeploy through the same workflow. The sign-in page disables the sign-in button while the API reports login is unavailable.
4. After the intended first administrator has signed in, store their exact verified Google email as `ADMIN_EMAIL` in the protected `render-management` GitHub Environment. Dispatch **Deploy API** with `operation=bootstrap-administrator` from `main`. The operation refuses a missing or blocked account and refuses to replace the first administrator. Verify the admin console after refreshing the session. Remove the bootstrap secret after use.
5. Complete the acceptance checks for [#41](https://github.com/aeontune/aeontune/issues/41) with a designated second Google account and record the date and result in the issue:
   - Sign in with the second account, sign out, reload, and confirm that the workspace requires sign-in again.
   - As the administrator, block the second account. Confirm that its open session stops working and a new sign-in is rejected. Restore sign-in and confirm that the account must sign in again.
   - Grant the second account administrator rights and confirm that it sees the administrator panel. Remove the grant and confirm that the panel disappears after a refresh.
   - In the Render dashboard, confirm the backup and recovery coverage of the PostgreSQL instance that holds `aeontune_production`. Restore into a separate temporary instance, check that the `auth_users` and `auth_user_access` row counts are plausible, and remove the temporary instance. Never restore over production as a test. A restore can create a paid instance, so the owner performs or approves it.
6. Keep live AI disabled. Production accounts and administrator grants do not enable AI.

## Workflows

- CI checks npm ci, audit, lint, typecheck, tests, build and formatting.
- Deploy API: runs automatically after successful main CI and supports manual dispatch for the same verified SHA. Can create the production database on request. For deploys, it migrates the database, checks the production service identity, deploys the SHA and verifies the public API.
- Deploy or suspend test API: reserve the shared backend by applying the `test-backend` label to one open same-repository PR targeting main. Subsequent successful CI for its exact head automatically deploys the PR unless SQL migration changes or incomplete diff metadata require manual review. With no label, automatic test deployment is skipped. Multiple selections block a deploy. For an already-green head, dispatch manually when selecting the PR. Pass the reviewed SHA before all manual PR deploys. Set operation deploy and a same-repository open PR number plus its exact reviewed head SHA, or 0 to test main. The approved SHA must match the current PR head. Requires a successful CI run for the exact target. Resumes test if suspended, deploys the commit and verifies /health plus /version. Set operation suspend to stop it. Shared concurrency prevents overlapping test-service operations; one PR at a time. Never suspend production. Resume may temporarily start the previously deployed version before the new deploy succeeds. If deploy fails, do not assume the previous version is suitable.
- PR CI and Build PR frontend preview produce a static artifact using `API_TEST_URL` and the verified PR SHA. They have no publication credentials. Same-repository PRs build automatically after successful CI.
- Deploy production frontend publishes the content site to `aeontune.com` and the app to `aeontune.com/app/` after successful CI for the exact current `main` commit. Configure the production Pages source as GitHub Actions and restrict the `github-pages` environment to `main`. The Pages custom domain, `PRODUCTION_FRONTEND` in `server/hosted-auth.ts` and `data-domains` in `shared/analytics.ts` must name the same host. Changing the host also moves visitors to a new browser storage, where projects saved at the old address do not appear. Production smoke checks the deployed version, the front page, the privacy page and the app bundle. When a change moves the app or its sign-in return path, the frontend and API deploy separately, so sign-in can return to the wrong page until both have finished.
- Publish isolated PR previews runs trusted `main` tooling on successful PR CI and PR closure signals. It validates artifacts against exact eligible PR heads and publishes the index and `/pr-N/` paths through `aeontune/aeontune-previews`. It removes closed, stale, failed and expired builds during reconciliation. Preview version labels append the first six characters of the exact PR head SHA. An artifact may hold pages, `preview-manifest.json` and, under `assets/` or `app/assets/`, files of the kinds that `ASSET` in `tools/assemble-pages.py` names: scripts, styles, fonts, pictures and mp3 samples. One file of another kind stops the preview of that PR. PR CI runs the same check on the built artifact with `--check`, so such a PR fails there. A preview that publication leaves out is a warning on the summary of its run, with the reason. To publish a new kind of file, add it to `ASSET` with a test in the change that starts to emit it; previews work again once that change is on `main`.
- Configure the preview repository Pages source as **Deploy from a branch**, `main` and `/(root)`, with custom domain `previews.aeontune.com` and **Enforce HTTPS** enabled. Keep its `CNAME` file in the publish branch. In the source repository, restrict the `preview-publication` GitHub Environment to `main` and store `PREVIEW_PUBLISH_TOKEN` there. Use a fine-grained token with Contents read/write scoped to the preview repository. Keep the token out of PR jobs. Set `PAGES_PREVIEWS_ENABLED=true` for automatic runs. A manual run while the variable is disabled publishes an empty preview index and removes managed previews.
- The preview workflow waits for the expected snapshot at the HTTPS preview origin before updating one comment per PR. The comment links to the verified preview at `https://previews.aeontune.com/pr-N/` and reports backend and migration testing requirements. A removed preview has its link cleared from the existing comment. Once per-PR Deployments are retired, repository administrators can delete inactive legacy `preview-pr-N` environments for closed PRs. Keep `github-pages`, `preview-publication` and `render-management`.
- After cutover, verify old `/pr-N/` URLs and preview assets on `aeontune.com` return 404. Verify test login on the isolated preview before the separate production sign-in rollout.
- Suspend closed PR test API: a secret-free pull_request closed signal triggers a trusted main workflow via workflow_run; the latter also supports manual dispatch. It never checks out PR code or uses PR artifacts. It reads the live Render deployment and GitHub PR state, and suspends only if the live SHA matches a closed same-repository PR head, no deployment is active, and no open PR or current main uses the SHA. If uncertain (including an older deployed PR revision), leave the service untouched and use manual suspend.

The management script checks the IDs are different and verifies the exact service ID, web service type and verified custom domain before modifying either. It uses GET /services/{serviceId}/custom-domains/{name}; the optional server field must match if present. Diagnostic logs include domain name, verification status and returned server ID only. If the check fails, verify the custom domain is assigned to the correct service in the Render dashboard. No fallback to an unverified service. Create the GitHub Actions environment render-management with deployment branches restricted to main only; move RENDER_API_KEY from repository secrets into that environment and remove the repository-level copy. Protect main. PR workflows must not receive the management key. No pull_request_target trigger is required; leave the GitHub default policy in place. Before testing a PR in the browser, confirm that /version on the test backend returns its exact SHA. The selected PR can trigger an automatic test deployment after successful CI. SQL migration remains an explicit reviewed operation. Preview publication never receives the Render management key. Do not deploy fork PRs to Render with secrets. Suspend test when finished. Conditional PR-close cleanup is best effort, not an idle timer. If a close signal is missed or skipped, use the manual cleanup workflow from main. All managed test operations share a concurrency group; do not operate the service concurrently from the Render dashboard.

## Version tags

Every merge increments package.json and the root package-lock.json version and updates CHANGELOG.md. The Tag verified version workflow creates a lightweight vMAJOR.MINOR.PATCH tag on the exact successful main CI push commit. A retry is idempotent for the same SHA; conflicting existing tags fail without moving the tag. Tags identify validated source snapshots, not proof of Render deployment. Use git checkout v0.1.4 to inspect that version, or git switch -c fix/from-v0.1.4 v0.1.4 to work from it. Production rollback requires separately deploying the corresponding frontend and backend versions, checking compatibility and retaining security fixes.

## Smoke test

After merge and green CI, deploy test with pull_request=0. Verify /health -> status ok, /version -> apiVersion 1, the expected SHA, and serviceName matching the Render display name or the test alias aeontune-staging. Verify capabilities reports AI disabled and compose returns 503; the deployment script now checks both automatically. Production health/version smoke tests may follow. Do not publish the unauthenticated workspace as a beta; workspace publication and live AI require the SECURITY.md gate. Only the sign-in-gated React frontend may be published before then.

## Pages and licensing

The owner made the source repository public because private organization repo Pages requires an eligible paid GitHub plan. Actions artifacts follow repository visibility. Do not upload secrets, private data or unapproved assets. Pages is not intended for commercial SaaS hosting. Under AGPL ensure applicable source access for the exact deployed version, including build scripts and notices, or verify separate rights-holder authorization and third-party compliance. Do not publish unapproved samples or private artifacts.

References: https://render.com/docs/deploys , https://render.com/docs/environment-variables , https://api-docs.render.com/reference/create-deploy .


The post-deploy API smoke checks verify health, version, the signed-out session and the disabled AI gate at the service's verified custom domain. If Google sign-in is enabled on the test workspace, they verify the expected preview route, the API-only root and the initial Google redirect without following it. Hosted Google sessions and administrator grants require the invited-user acceptance test. The Pages workflow verifies the production commit marker, HTML and browser bundle after publishing.
