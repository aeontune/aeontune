#!/usr/bin/env bash
# Called only by trusted workflows. Never run PR code with the Render management key.
set -euo pipefail

mode="${1:?deploy or suspend}"
target="${2:?production or test}"
: "${RENDER_API_KEY:?Missing Render API key}"
: "${RENDER_SERVICE_ID:?Missing production service ID}"
: "${RENDER_TEST_SERVICE_ID:?Missing test service ID}"
[[ "$RENDER_SERVICE_ID" =~ ^srv-[a-zA-Z0-9]+$ ]]
[[ "$RENDER_TEST_SERVICE_ID" =~ ^srv-[a-zA-Z0-9]+$ ]]
[[ "$RENDER_SERVICE_ID" != "$RENDER_TEST_SERVICE_ID" ]] || { echo "Service IDs must differ"; exit 1; }
case "$target" in
  production) id="$RENDER_SERVICE_ID"; name="aeontune-api"; url="${API_URL:-}";;
  test) id="$RENDER_TEST_SERVICE_ID"; name="aeontune-api-test"; url="${API_TEST_URL:-}";;
  *) exit 2;;
esac

api="https://api.render.com/v1/services/$id"
request() {
  curl --fail-with-body --silent --show-error --connect-timeout 10 --max-time 40 \
    -H "Authorization: Bearer $RENDER_API_KEY" -H "Content-Type: application/json" "$@"
}
service="$(request "$api")"
[[ "$(jq -er '.id' <<< "$service")" == "$id" ]]
[[ "$(jq -er '.name' <<< "$service")" == "$name" ]] || { echo "Unexpected service name"; exit 1; }

if [[ "$mode" == suspend ]]; then
  [[ "$target" == test ]] || { echo "Production suspension prohibited"; exit 1; }
  if [[ "$(jq -r '.suspended' <<< "$service")" != suspended ]]; then
    request -X POST "$api/suspend" >/dev/null
  fi
  echo "Test service suspend requested."
  exit 0
fi
[[ "$mode" == deploy ]]
: "${COMMIT_SHA:?Missing commit SHA}"
[[ "$COMMIT_SHA" =~ ^[0-9a-f]{40}$ ]]
[[ "$url" == https://* ]] || { echo "Expected HTTPS API URL"; exit 1; }
if [[ "$(jq -r '.suspended' <<< "$service")" == suspended ]]; then
  [[ "$target" == test ]] || { echo "Production is suspended; resume manually"; exit 1; }
  request -X POST "$api/resume" >/dev/null
  for i in {1..30}; do
    service="$(request "$api")"
    [[ "$(jq -r '.suspended' <<< "$service")" == not_suspended ]] && break
    sleep 5
  done
  [[ "$(jq -r '.suspended' <<< "$service")" == not_suspended ]]
fi

payload="$(jq -nc --arg commitId "$COMMIT_SHA" '{commitId:$commitId}')"
deploy="$(request -X POST -d "$payload" "$api/deploys")"
deploy_id="$(jq -er '.id' <<< "$deploy")"
echo "Requested $target deployment $deploy_id for $COMMIT_SHA"
for i in {1..90}; do
  status="$(request "$api/deploys/$deploy_id" | jq -er '.status')"
  case "$status" in
    live) break;;
    build_failed|update_failed|pre_deploy_failed|canceled|deactivated)
      echo "Deployment failed: $status"; exit 1;;
  esac
  sleep 10
done
[[ "$status" == live ]] || { echo "Timed out waiting for live deploy"; exit 1; }
for i in {1..12}; do
  if curl --fail --silent --show-error --max-time 20 "${url%/}/health" | jq -e '.status == "ok"' >/dev/null &&
     curl --fail --silent --show-error --max-time 20 "${url%/}/version" | jq -e --arg sha "$COMMIT_SHA" --arg name "$name" '.commitSha == $sha and .serviceName == $name and .apiVersion == 1' >/dev/null; then
    echo "Verified $target health, commit and service identity."
    exit 0
  fi
  sleep 10
done
echo "Deployment live but public endpoint did not match expected version."
exit 1
