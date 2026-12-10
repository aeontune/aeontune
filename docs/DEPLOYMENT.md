# Deployment

Initial hosting: GitHub Pages for non-commercial development and two separate Render web services. The owner provisioned both services and confirmed successful deployments and all GET smoke endpoints for 0.1.0 on 2026-12-07. No provisioning or DNS changes are performed by the repository.

## Local development

Client 4200, API 4201. Use Node from .nvmrc and npm 10. Run npm ci after the verified lockfile is committed, then npm run dev. Combined mode uses npm run start:app. Docker is planned.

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

## GitHub Actions settings

| Name | Type | Value |
| --- | --- | --- |
| API_URL | Variable | https://api.aeontune.com |
| API_TEST_URL | Variable | https://api-test.aeontune.com |
| RENDER_SERVICE_ID | Variable | Production srv-... |
| RENDER_TEST_SERVICE_ID | Variable | Test srv-... |
| RENDER_API_KEY | Environment secret: render-management | Key authorized to read and deploy both services and resume/suspend the test service |
| PAGES_PREVIEWS_ENABLED | Variable | true for development previews and the approved test sign-in trial |

Configure each service's NODE_VERSION (22.23.5) and ALLOWED_ORIGINS (production frontend is https://www.aeontune.com; apex redirects to www). PORT is injected by Render. OPENAI_API_KEY and OPENAI_MODEL are server-side only and remain unset pending the security release gate.

### Invited Google sign-in on the Render test service

The test service serves API and OAuth endpoints at `https://api-test.aeontune.com`. The workspace is the reviewed Pages preview at `https://www.aeontune.com/pr-N/`. The owner approved sharing the browser origin for test sessions until previews move to a separate origin. Production sign-in remains disabled.

1. Review the exact candidate PR commit and confirm CI for that SHA before adding credentials. Keep automatic Render deployments off and finish any running test deployment. If the deployed workflow predates enforcement of the commit pin, reserve an exclusive test window and prevent any other test deployment while the credentials are configured. Set the following variables directly on the Render test service, outside shared environment groups. Leave any environment groups free of these values.
   - `AUTH_TEST_ENABLED=true`. The protected manual workflow manages `AUTH_TEST_REVIEWED_SHA`.
   - `ALLOWED_EMAILS` with comma-separated complete Google account email addresses. Matching ignores case and surrounding whitespace, so partial addresses and domains cannot grant access.
   - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from the separate test OAuth client. Register its exact redirect URI as `https://api-test.aeontune.com/auth/google/callback` and invite the same accounts in Google Cloud if its OAuth application is in Testing mode.
   - `DATABASE_URL` using the dedicated test runtime role and `aeontune_testing`. Use the Render internal URL without query options and the grants below.
2. Keep the existing test Render build command `npm ci --include=dev && npm run build:server`, start command `npm start` and health check `/health`. The server build produces only the backend. Ensure request logs do not retain OAuth callback query strings. Save settings without triggering a deploy while the existing service still runs an earlier revision.
3. Dispatch **Deploy or suspend test API** from `main` with `operation=deploy`, the PR number and `expected_sha` equal to the full reviewed PR head SHA. For hosted sign-in, the workflow saves that SHA to Render immediately before deploying, after any requested migration. The workflow also writes the reviewed PR number as `AUTH_TEST_PREVIEW_PR`. The test callback returns the user to the configured Pages preview. There is no separate per-PR Render configuration step. Enable `migrate_database` if the test database needs the candidate migrations. The workflow resumes a suspended test service. Open the test workspace, use an invited account, and verify sign-out. Verify an uninvited account cannot create a session. Production and live AI stay disabled.
4. After the trial, remove the hosted sign-in flag, pin, allowlist and both Google credentials, then redeploy and verify `loginAvailable:false`. The updated workflow blocks other PR SHAs while sign-in settings exist. Any change to the candidate requires a fresh review, successful CI and a manual dispatch for the new head. Automatic runs cannot update the pin.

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

After the intended first administrator signs in to the test studio, set `TEST_ADMIN_BOOTSTRAP_EMAIL` in the protected GitHub `render-management` environment. Dispatch **Prepare test database runtime** from `main` with `operation=bootstrap-administrator`. It grants access only to the unique existing signed-in account that matches the configured address, keeps the address out of logs and stops if a different administrator already exists. Refresh the test studio after success. No Render config change or backend deployment is necessary.

The runtime cannot directly write the administrator column or delete access records. Migration 0003 grants the dedicated Render test role permission to execute the narrow administrator function in the test database. For alternative test runtime roles, grant EXECUTE on public.set_account_administrator(text, text, boolean) after applying the migration.

## Production database and deploy

A successful push CI run for the current `main` commit triggers **Deploy API**. Use manual dispatch from `main` for retries or to create the database. The `render-management` environment provides its `DATABASE_URL` secret only to the production database step. Use the external PostgreSQL URL whose database component is `aeontune_production`. This is a migration or operator credential. Supply a separate least-privilege runtime credential to the production web service when activating database access. The running API currently opens no database connection.

1. Select `operation=create-database` once. The command connects to the maintenance database with the production operator credential and creates `aeontune_production` on that instance. The role needs permission to create a database. The command removes `PUBLIC` access before allowing connections, and verifies the settings on repeat runs. This operation does not deploy the API. Configure backups and arrange separate runtime access before storing hosted user data.
2. Select `operation=deploy` to apply pending migrations from the checked-out `main` commit and deploy that exact API revision. An unchanged migration history is a no-op. A divergent history or a failed migration blocks the deployment. Review schema changes for compatibility with the currently running API.

## Workflows

- CI checks npm ci, audit, lint, typecheck, tests, build and formatting.
- Deploy API: runs automatically after successful main CI and supports manual dispatch for the same verified SHA. Can create the production database on request. For deploys, it migrates the database, checks the production service identity, deploys the SHA and verifies the public API.
- Deploy or suspend test API: reserve the shared backend by applying the `test-backend` label to one open same-repository PR targeting main. Subsequent successful CI for its exact head automatically deploys the PR unless SQL migration changes or incomplete diff metadata require manual review. With no label, automatic test deployment is skipped. Multiple selections block a deploy. For an already-green head, dispatch manually when selecting the PR. Pass the reviewed SHA before all manual PR deploys. Set operation deploy and a same-repository open PR number plus its exact reviewed head SHA, or 0 to test main. The approved SHA must match the current PR head. Requires a successful CI run for the exact target. Resumes test if suspended, deploys the commit and verifies /health plus /version. Set operation suspend to stop it. Shared concurrency prevents overlapping test-service operations; one PR at a time. Never suspend production. Resume may temporarily start the previously deployed version before the new deploy succeeds. If deploy fails, do not assume the previous version is suitable.
- Build PR frontend preview: creates an Actions build artifact using API_TEST_URL and the verified PR SHA. It never uses production API credentials or publishes to Pages. Serve the artifact locally over HTTP for now. CI now also automatically builds artifacts after successful checks for same-repository PRs. Hosted development previews use the same Pages domain and /pr-N/ paths. Enable PAGES_PREVIEWS_ENABLED=true for development and approved test sessions. The active PR preview starts Google sign-in directly through the test API. After the callback, the workspace opens at that PR preview.
- Deploy frontend and PR previews: trusted main workflow checks successful CI for the exact checked-out main commit, builds the production React frontend with API_URL=https://api.aeontune.com and BASE_HREF=/, and combines dist/ with exact successful same-repository CI artifacts. Preview assets use relative paths and API_TEST_URL; both environments use the same React source and CSS. The header displays v<package version> on production and local builds, and v<package version>-<first six characters of the exact PR head SHA> on previews (PR_PREVIEW=true). Hover over the label to see the full SHA when available. The version is read from package.json at build time. Configure Pages source as GitHub Actions, custom domain www.aeontune.com, and github-pages environment restricted to main. The production build updates on main CI completion even when previews are disabled. Set PAGES_PREVIEWS_ENABLED=true to reconcile previews automatically on CI completion and PR close. If current main has not passed CI, keep the existing deployment until a subsequent successful run. Preview index is /previews.html and each current verified PR is /pr-N/. Closed, stale, failed and expired builds are removed on reconciliation. No extra publishing key or repository. After successful Pages deployment, the trusted workflow records a GitHub Deployment for each published current PR SHA with environment preview-pr-N and environment_url https://www.aeontune.com/pr-N/. The workflow also posts or updates one GitHub Actions comment per PR with the published URL, short commit SHA and suggested test backend work. The comment classifies the exact PR diff and reports frontend-only, backend deploy, SQL migration plus deploy, or manual review if the diff is incomplete. Shared runtime changes, relevant backend build settings and runtime dependency changes count as backend impact. A version bump alone has no backend impact. The comment never triggers a Render deploy or migration. All PR previews use the shared test API. When a preview is removed, it updates the existing comment so it no longer links to the unpublished page. Replaced or removed managed preview deployments become inactive. Deployment metadata indicates frontend publication, not test API deployment. Remove same-origin previews before enabling production OAuth sessions, or first move previews to a separate origin. Do not publish without owner approval and applicable licensing clearance.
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
