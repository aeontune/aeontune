---
name: aeontune-render-testing
description: Deploy and verify reviewed AeonTune development branches on the shared Render test API, or manually migrate the test authentication database.
---

# AeonTune Render testing

Read [deployment instructions](../../../docs/DEPLOYMENT.md) and [security requirements](../../../docs/SECURITY.md). Use the existing GitHub Actions workflows. Keep Google sign-in and live AI disabled until separately approved.

## Test a development branch

1. Verify the PR is open, its head belongs to `aeontune/aeontune`, and its base is `main`. Resolve its full reviewed head SHA and confirm that exact SHA passed the automatic `pull_request` CI run. A Pages preview can be live independently of the test API.
2. Dispatch **Deploy or suspend test API** from `main`, using `operation=deploy`, the PR number and `expected_sha` set to the reviewed SHA. The shared test service can serve one PR at a time.

   ```bash
   gh workflow run deploy-api-test.yml --repo aeontune/aeontune --ref main \
     -f operation=deploy -f pull_request="$pr_number" -f expected_sha="$reviewed_sha"
   ```

3. Wait for the run and verify the live endpoint at `https://api-test.aeontune.com`. Expect `/health` to return `ok`, `/version` to report the full reviewed SHA and API version 1, and `/api/v1/session` to report sign-in unavailable. Verify `/api/v1/capabilities` reports AI disabled and `POST /api/v1/compose` returns HTTP 503.
4. If the run reports a version mismatch, inspect the live SHA and the workflow log. Render has reported the test service name as `aeontune-testing` while the API reported `aeontune-staging`. Report a name-only verification failure separately from the deployed SHA. Render operations validate the exact service ID, web service type and verified custom domain.
5. Suspend the test service only when requested or through the existing PR-close cleanup, which compares the live SHA against PR state. Keep production out of test operations.

## Migrate the test database

1. Verify that **Migrate test authentication database** is on `main`, its exact `main` commit passed push CI, and the `render-management` GitHub Environment permits only `main`. The environment secret `DATABASE_URL_TESTING` must hold the external URL for `aeontune_testing` with migration credentials. The backend runtime role is separate.
2. When asked to apply the test migration, manually dispatch from `main`.

   ```bash
   gh workflow run migrate-test-auth-database.yml --repo aeontune/aeontune --ref main
   ```

3. Wait for success and confirm that the log reports the schema migrated or current. The migration uses trusted `main` code; use the disposable PostgreSQL instance in PR CI for unmerged schema changes. The test API can still run a reviewed development commit against the approved test schema.
4. To verify the runtime role, run `npm run auth:db -- check` with the test backend’s `DATABASE_URL` from an authorized environment with database access. Migration success alone does not verify runtime grants. Keep production credentials and all connection URLs out of commands, logs, PRs and chat.
