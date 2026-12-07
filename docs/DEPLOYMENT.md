# Deployment

Initial hosting: GitHub Pages for non-commercial development and two separate Render web services. The owner is preparing the services. No provisioning or DNS changes are performed by the repository.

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

render.yaml is a reference blueprint for new services. Do not use it to create duplicates of existing manually configured services. Keep environment variables and credentials separate. The test service must not have production credentials or data. Leave OPENAI_API_KEY and OPENAI_MODEL unset initially on test so AI is disabled; only configure a separate budget-limited test key when real AI testing is required.

## GitHub Actions settings

| Name | Type | Value |
| --- | --- | --- |
| API_URL | Variable | https://api.aeontune.com |
| API_TEST_URL | Variable | https://api-test.aeontune.com |
| RENDER_SERVICE_ID | Variable | Production srv-... |
| RENDER_TEST_SERVICE_ID | Variable | Test srv-... |
| RENDER_API_KEY | Secret | Key authorized to read and deploy both services and resume/suspend the test service |
| BASE_HREF | Optional variable | / for custom domain; /aeontune/ for project Pages |

Configure each service's NODE_VERSION (22.23.5), ALLOWED_ORIGINS (exact trusted frontend origins), and distinct strong AEONTUNE_ACCESS_TOKEN. OPENAI_API_KEY and OPENAI_MODEL are server-side only. PORT is injected by Render. Do not put credentials in frontend builds. CORS is not authentication.

## Workflows

- CI checks npm ci, audit, lint, typecheck, tests, build and formatting.
- Deploy API: manually run from main after successful CI for that exact SHA. Checks production service identity and deploys the SHA. Polls until live, then verifies /health and /version.
- Deploy or suspend test API: manually run from main. Set operation deploy and a same-repository open PR number, or 0 to test main. Requires a successful CI run for the exact target. Resumes test if suspended, deploys the commit and verifies /health plus /version. Set operation suspend to stop it. Shared concurrency prevents overlapping test-service operations; one PR at a time. Never suspend production. Resume may temporarily start the previously deployed version before the new deploy succeeds. If deploy fails, do not assume the previous version is suitable.
- Build PR frontend preview: creates a private Actions build artifact using API_TEST_URL and the verified PR SHA. It never uses production API credentials or publishes to Pages. Serve the artifact locally over HTTP for now. Hosted PR preview paths and cleanup are a subsequent task.
- Deploy frontend: manual production Pages deployment from main, after checks. GitHub Pages settings and domain must be configured first.

The management script checks the IDs are different and verifies service names before modifying either. Only workflows from main receive management credentials. Do not use pull_request_target to execute PR code with secrets. Before testing a PR in the browser, confirm that /version on the test backend returns its exact SHA. Do not deploy fork PRs to Render with secrets. Suspend test when finished; suspension is manual initially to avoid shutting down a service currently used by another PR.

## First smoke test

After merge and green CI, deploy test with pull_request=0. Verify /health -> status ok, /version -> apiVersion 1, serviceName aeontune-api-test and expected SHA. Verify capabilities reports AI disabled until separately configured, and the compose endpoint refuses unauthorized requests. Then deploy production, test its version, and publish the frontend when authorized.

## Pages and licensing

Private organization repo Pages requires an eligible GitHub plan; public output may expose the frontend. Pages is not intended for commercial SaaS hosting. Under AGPL ensure applicable source access for the exact deployed version, including build scripts and notices, or verify separate rights-holder authorization and third-party compliance. Do not publish unapproved samples or private artifacts.

References: https://render.com/docs/deploys , https://render.com/docs/environment-variables , https://api-docs.render.com/reference/create-deploy .
