# Deployment plan

Initial targets follow SCORCH and Sirad Morse. No services have been provisioned.

## Local

Proposed ports: client 4200, API 4201 (avoid existing 4000/4001 and 4100/4101). Root scripts: npm run dev, dev:client, dev:server, start, start:app, build, typecheck, lint, format, test. Combined mode serves dist from Express when SERVE_FRONTEND=true. Docker deployment later uses the same application and server settings.

## GitHub Pages (non-commercial development)

Static Vite output only; no server or private keys in browser bundle. Plan .github/workflows/ci.yml, deploy-frontend.yml and deploy-api.yml. Build from main after checks, deploy via Pages Actions or gh-pages branch (decision pending). PR previews optional, only with safe staging API; do not give previews production write access. Configure base path for /aeontune/ or custom domain, use hash routes and relative asset URLs. Initial expected project site is https://aeontune.github.io/aeontune/ if Pages is enabled. Custom domain aeontune.com is a candidate, not confirmed or configured.

Private organization repository requires an eligible GitHub plan (Team or Enterprise in this context); Pages output may be public despite private source. Do not expose private samples or documentation. GitHub Pages is not suitable for commercial SaaS: migrate frontend before commercial launch. See https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits .

## Render

Proposed service aeontune-api, Frankfurt region if available; service tier to be selected by owner. Blueprint render.yaml and API deploy workflow follow once the server builds. Bind 0.0.0.0:$PORT, health endpoint /health, start compiled server, use npm ci and immutable lockfile. Deploy main only after CI and on relevant server/shared/dependency changes; no auto-deploy duplication. Configure exact origins and require auth for AI routes before opening to the internet. Free-tier cold starts and ephemeral disk must not lose user projects; browser is canonical for v1. Use managed persistent storage for later cloud projects.

| Setting | Location | Purpose |
| --- | --- | --- |
| API_URL | GitHub Actions variable / frontend build | Public API base URL |
| BASE_HREF | frontend build | Pages path |
| COMMIT_SHA | frontend build | Build identity |
| PORT | Render / server | HTTP listener |
| ALLOWED_ORIGINS | Render / server | Explicit origin allowlist |
| SERVE_FRONTEND | server | Optional combined local mode |
| OPENAI_API_KEY | Render secret / local ignored env | Provider credentials |
| RENDER_API_KEY | GitHub Actions secret | Deploy API only if chosen |
| RENDER_SERVICE_ID | GitHub Actions variable | Deploy target |

Never use provider keys or Render credentials in Vite environment variables or frontend build. Deploy secrets only after user authorization. CORS does not protect against direct API calls. Use server-side authentication, request limits, quotas and timeouts; protect logs and project data. No paid resources or DNS changes yet.

References: https://render.com/docs/web-services and https://render.com/docs/blueprint-spec .
