---
name: aeontune-render-testing
description: Deploy and verify reviewed AeonTune development branches on the shared Render test API, or manually migrate the test authentication database.
---

# AeonTune Render testing

Read [deployment instructions](../../../docs/DEPLOYMENT.md) and [security requirements](../../../docs/SECURITY.md). Use the existing GitHub Actions workflows. Keep Google sign-in and live AI disabled until separately approved.

## Test a development branch

1. Verify the PR is open, its head belongs to `aeontune/aeontune`, and its base is `main`. Resolve its full reviewed head SHA and confirm that exact SHA passed the automatic `pull_request` CI run. Use the preview comment's test requirements as a starting point. A Pages preview can be live independently of the test API.
2. Dispatch **Deploy or suspend test API** from `main`, using `operation=deploy`, the PR number and `expected_sha` set to the reviewed SHA. The shared test service can serve one PR at a time.

   ```bash
   gh workflow run deploy-api-test.yml --repo aeontune/aeontune --ref main \
     -f operation=deploy -f pull_request="$pr_number" -f expected_sha="$reviewed_sha"
   ```

3. If the PR includes schema changes, add `-f migrate_database=true` to the same dispatch. The workflow applies the reviewed commit's SQL before deploying that commit. Review both the code and its SQL before dispatching.
4. Wait for the run and verify the live endpoint at `https://api-test.aeontune.com`. Expect `/health` to return `ok`, `/version` to report the full reviewed SHA and API version 1, and `/api/v1/session` to report sign-in unavailable. Verify `/api/v1/capabilities` reports AI disabled and `POST /api/v1/compose` returns HTTP 503.
5. If the run reports a version mismatch, inspect the live SHA and the workflow log. The test API may report `aeontune-staging` when Render shows `aeontune-testing`. Render operations validate the exact service ID, web service type and verified custom domain.
6. Suspend the test service only when requested or through the existing PR-close cleanup, which compares the live SHA against PR state. Keep production out of test operations.

## Migrate the test database

1. Verify that the updated **Deploy or suspend test API** workflow is on `main` and that the `render-management` GitHub Environment permits only `main`. Its `DATABASE_URL_TESTING` secret holds the external URL for `aeontune_testing` with migration credentials.
2. Use the same manual dispatch with `migrate_database=true`. The workflow runs trusted `main` tooling and retrieves only numbered SQL files from the exact selected commit. Check the log for a migrated or current schema before the deploy step. If migration history diverges, confirm how to reconcile the shared test database before switching branches.
3. To verify the runtime role, run `npm run auth:db -- check` with the test backend’s `DATABASE_URL` from an authorized environment with database access. Migration success alone does not verify runtime grants. Keep production credentials and all connection URLs out of commands, logs, PRs and chat.

## Prepare the test database runtime

If the test service rejects its database role, manually dispatch `prepare-test-runtime.yml` from `main` after the test schema migration. The workflow verifies the test service and database, configures the dedicated limited role using protected credentials, and updates only the test service's `DATABASE_URL`. After it succeeds, deploy the same reviewed PR commit and verify the live result.
