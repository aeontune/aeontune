---
name: aeontune-render-testing
description: Deploy and verify reviewed AeonTune development branches on the shared Render test API, or manually migrate the test authentication database.
---

# AeonTune Render testing

Read [deployment instructions](../../../docs/DEPLOYMENT.md) and [security requirements](../../../docs/SECURITY.md). Use the existing GitHub Actions workflows. Keep live AI disabled and enable Google sign-in only for an owner-approved test.

## Validate before merge

- Use the Pages preview and the shared Render test backend to validate the actual candidate while the PR is open. Do not require a feature PR to merge before enabling its functional test.
- Run privileged orchestration from `main` to protect its GitHub Environment and credentials. Select the reviewed PR number and its exact successful head SHA as the deployment and migration target. Recheck CI and redeploy after any new commit. If the required orchestration itself is missing from `main`, keep its minimal change in a separate infrastructure PR and validate that independently of the unmerged feature.
- Use the published PR preview for frontend-only changes. For backend changes, deploy the exact PR commit to the test API. For database changes, apply the exact PR migrations to the test database before deploying that same commit.
- Treat preview publication and CI as separate checks from functional acceptance. Verify the served frontend and, when needed, the live API SHA, schema and user flow before reporting the PR ready. Report any unavailable dependencies and untested behavior explicitly. Leave merging to the owner.

## Production and the shared test backend

- Production Pages and the production backend publish from the exact successful current `main` commit. A production backend deployment applies its pending production migrations first. Never send a PR revision to production.
- Publish a Pages preview for each eligible PR automatically at `https://previews.aeontune.com/pr-N/`. Keep PR previews configured for the test API. A frontend-only PR can use the deployed test API when its contract is compatible.
- Reserve the shared Render test backend for one PR at a time. Use the single `test-backend` PR label as the selection. If no PR or multiple PRs carry the label, automatic backend deployment must stop. Move the label explicitly before handing the backend to another PR. Use manual dispatch to deploy a head whose CI already completed before selection.
- An automatic deploy may update the selected PR after successful CI for its exact current head. Keep manual dispatch for explicit QA and retries. Preserve exact SHA checks, the hosted sign-in pin and explicit review before applying database migrations. Do not surprise another PR by replacing its backend.
- Use the post-deploy API checks and the separate Pages production smoke run. Report the active PR and exact live backend SHA separately from the Pages preview status. A successful Pages deployment does not establish that its PR controls the shared backend.

## Test a development branch

1. Verify the PR is open, its head belongs to `aeontune/aeontune`, and its base is `main`. Resolve its full reviewed head SHA and confirm that exact SHA passed the automatic `pull_request` CI run. Use the preview comment's test requirements as a starting point. A Pages preview can be live independently of the test API.
2. Dispatch **Deploy or suspend test API** from `main`, using `operation=deploy`, the PR number and `expected_sha` set to the reviewed SHA. The shared test service can serve one PR at a time.

   ```bash
   gh workflow run deploy-api-test.yml --repo aeontune/aeontune --ref main \
     -f operation=deploy -f pull_request="$pr_number" -f expected_sha="$reviewed_sha"
   ```

3. If the PR includes schema changes, add `-f migrate_database=true` to the same dispatch. The workflow applies the reviewed commit's SQL before deploying that commit. Review both the code and its SQL before dispatching.
4. The workflow resumes the test service if it is suspended. Wait for the run and verify `https://api-test.aeontune.com`. Expect `/health` to return `ok` and `/version` to report the full reviewed SHA and API version 1. Check that `/api/v1/session` matches the approved test configuration. Verify `/api/v1/capabilities` reports `ai: false`, that signed-out AI requests are refused, and `POST /api/v1/compose` returns HTTP 503.
5. If the run reports a version mismatch, inspect the live SHA and the workflow log. The test API may report `aeontune-staging` when Render shows `aeontune-testing`. Render operations validate the exact service ID, web service type and verified custom domain.
6. Suspend the test service only when requested or through the existing PR-close cleanup, which compares the live SHA against PR state. Keep production out of test operations.

## Test real Google sign-in

Use the reviewed Pages preview. Its sign-in button navigates to the test API, whose callback returns to `app/` below the configured PR path. Verify that the API root serves no frontend. Configure the separate test OAuth client, `ALLOWED_EMAILS` and least-privilege test database role as described in the deployment instructions. Dispatch the reviewed SHA once through the protected GitHub workflow. The manual deployment updates `AUTH_TEST_REVIEWED_SHA` and `AUTH_TEST_PREVIEW_PR` in Render after any requested migration. Automatic runs cannot change them. While credentials are configured, restrict the service to that reviewed PR SHA. If the deployed workflow predates the SHA pin check, coordinate a single exclusive test window with the owner and keep all other deployments off the test service until the credentials are removed. Check a permitted account, an uninvited account, sign-out and the disabled AI gate. Use test authorization results for review before merging.

## Migrate the test database

1. Verify that the updated **Deploy or suspend test API** workflow is on `main` and that the `render-management` GitHub Environment permits only `main`. Its `DATABASE_URL_TESTING` secret holds the external URL for `aeontune_testing` with migration credentials.
2. Use the same manual dispatch with `migrate_database=true`. The workflow runs trusted `main` tooling and retrieves only numbered SQL files from the exact selected commit. Check the log for a migrated or current schema before the deploy step. If migration history diverges, confirm how to reconcile the shared test database before switching branches.
3. To verify the runtime role, run `npm run auth:db -- check` with the test backend’s `DATABASE_URL` from an authorized environment with database access. Migration success alone does not verify runtime grants. Keep production credentials and all connection URLs out of commands, logs, PRs and chat.

## Prepare the test database runtime

If the test service rejects its database role, manually dispatch `prepare-test-runtime.yml` from `main` after the test schema migration. The workflow verifies the test service and database, configures the dedicated limited role using protected credentials, and updates only the test service's `DATABASE_URL`. After it succeeds, deploy the same reviewed PR commit and verify the live result.

## Grant the first test administrator

The intended administrator must have signed in previously. Set their verified address as the protected `render-management` secret `ADMIN_EMAIL`. Dispatch `prepare-test-runtime.yml` from `main` with `operation=bootstrap-administrator`. On success, the administrator can refresh the test studio. This operation is limited to the test database and will not replace an existing administrator.
