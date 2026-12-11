#!/usr/bin/env bash
# Called only by trusted workflows. Never run PR code with the Render management key.
set -euo pipefail

mode="${1:?deploy, check-pr-deploy, check-production-runtime, suspend or reconcile-closed}"
target="${2:?production or test}"
: "${RENDER_API_KEY:?Missing Render API key}"
: "${RENDER_SERVICE_ID:?Missing production service ID}"
: "${RENDER_TEST_SERVICE_ID:?Missing test service ID}"
[[ "$RENDER_SERVICE_ID" =~ ^srv-[a-zA-Z0-9]+$ ]]
[[ "$RENDER_TEST_SERVICE_ID" =~ ^srv-[a-zA-Z0-9]+$ ]]
[[ "$RENDER_SERVICE_ID" != "$RENDER_TEST_SERVICE_ID" ]] || { echo "Service IDs must differ"; exit 1; }
case "$target" in
  production) id="$RENDER_SERVICE_ID"; domain="api.aeontune.com"; url="${API_URL:-}";;
  test) id="$RENDER_TEST_SERVICE_ID"; domain="api-test.aeontune.com"; url="${API_TEST_URL:-}";;
  *) exit 2;;
esac
if [[ "$mode" == deploy && "${url%/}" != "https://$domain" ]]; then
  echo "Unexpected API URL"
  exit 1
fi

api="https://api.render.com/v1/services/$id"
request() {
  curl --fail-with-body --silent --show-error --connect-timeout 10 --max-time 40 \
    -H "Authorization: Bearer $RENDER_API_KEY" -H "Content-Type: application/json" "$@"
}
service="$(request "$api")"
[[ "$(jq -er '.id' <<< "$service")" == "$id" ]]
name="$(jq -er '.name | select(type == "string" and length > 0)' <<< "$service")"
[[ "$(jq -er '.type' <<< "$service")" == web_service ]] || { echo "Unexpected service type"; exit 1; }
# Display names are not stable identifiers. Confirm the verified domain belongs to the exact ID.
# The single-domain endpoint is scoped to the validated service ID.
# Its server field is optional. If returned, its ID must agree.
if ! domain_info="$(request "$api/custom-domains/$domain")"; then
  echo "Could not retrieve $domain for the selected service. Check Render Custom Domains."
  exit 1
fi
echo "Domain metadata (name, verification status, server ID):"
jq -c '{name, verificationStatus, serverId: .server.id}' <<< "$domain_info"
jq -e --arg domain "$domain" --arg id "$id" '
  type == "object" and .name == $domain and .verificationStatus == "verified"
  and (.server.id == null or .server.id == $id)
' <<< "$domain_info" >/dev/null || { echo "Domain identity or verification mismatch: $domain"; exit 1; }
echo "Verified $target service identity: $name ($domain)"

if [[ "$target" == production && ( "$mode" == deploy || "$mode" == check-production-runtime ) ]]; then
  login_expected=false
  settings="$(curl --silent --show-error --connect-timeout 10 --max-time 40 \
    -H "Authorization: Bearer $RENDER_API_KEY" -w '\n%{http_code}' "$api/env-vars/AUTH_PRODUCTION_ENABLED")"
  case "${settings##*$'\n'}" in
    200) if jq -e '.value == "true"' <<< "${settings%$'\n'*}" >/dev/null; then login_expected=true; fi;;
    404) ;;
    *) echo "Could not verify the production sign-in setting."; exit 1;;
  esac
  if [[ "$mode" == check-production-runtime ]]; then
    if [[ "${CHECK_RUNTIME_IF_AUTH_ENABLED:-}" == true && "$login_expected" == false ]]; then
      echo "Production sign-in is disabled. Runtime verification is available as a manual operation."
      exit 0
    fi
    runtime="$(request "$api/env-vars/DATABASE_URL")"
    RENDER_RUNTIME_RESPONSE="$runtime" node tools/check-render-production-runtime.mjs
    exit 0
  fi
fi

if [[ "$mode" == check-pr-deploy || ( "$mode" == deploy && "${PR_DEPLOY:-}" == true ) ]]; then
  [[ "$target" == test ]]
  : "${COMMIT_SHA:?Missing reviewed PR commit}"
  [[ "$COMMIT_SHA" =~ ^[0-9a-f]{40}$ ]]
  for key in ALLOWED_EMAILS GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET; do
    status="$(curl --silent --show-error --connect-timeout 10 --max-time 40 \
      -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $RENDER_API_KEY" \
      "$api/env-vars/$key")"
    case "$status" in
      404) ;;
      200)
        : "${PR:?Missing reviewed PR number}"
        [[ "$PR" =~ ^[1-9][0-9]*$ ]]
        pin_url="$api/env-vars/AUTH_TEST_REVIEWED_SHA"
        pr_url="$api/env-vars/AUTH_TEST_PREVIEW_PR"
        pinned_sha="$(request "$pin_url" 2>/dev/null | jq -er '.value')" || pinned_sha=''
        pinned_pr="$(request "$pr_url" 2>/dev/null | jq -er '.value')" || pinned_pr=''
        if [[ "$pinned_sha" != "$COMMIT_SHA" || "$pinned_pr" != "$PR" ]]; then
          if [[ "${AUTHORIZE_REVIEWED_PR:-}" != true ]]; then
            echo "Hosted sign-in settings are present. Manually deploy the reviewed PR commit first."
            exit 1
          fi
          if [[ "$mode" == check-pr-deploy ]]; then
            echo "The manual deployment will authorize the exact reviewed PR commit."
            break
          fi
          pin_payload="$(jq -nc --arg sha "$COMMIT_SHA" '{value:$sha}')"
          pr_payload="$(jq -nc --arg pr "$PR" '{value:$pr}')"
          if [[ "$pinned_pr" != "$PR" ]]; then
            request -X PUT -d "$pr_payload" -o /dev/null "$pr_url"
          fi
          if [[ "$pinned_sha" != "$COMMIT_SHA" ]]; then
            request -X PUT -d "$pin_payload" -o /dev/null "$pin_url"
          fi
          request "$pin_url" | jq -e --arg sha "$COMMIT_SHA" '.value == $sha' >/dev/null
          request "$pr_url" | jq -e --arg pr "$PR" '.value == $pr' >/dev/null
          echo "Authorized the exact reviewed PR commit on the test service."
        fi
        echo "Test service permits this exact reviewed commit during the Google sign-in trial."
        break;;
      *) echo "Could not verify hosted sign-in is unconfigured for a PR deployment."; exit 1;;
    esac
  done
  if [[ "$mode" == check-pr-deploy ]]; then
    exit 0
  fi
fi

if [[ "$mode" == reconcile-closed ]]; then
  [[ "$target" == test ]] || { echo "Production suspension prohibited"; exit 1; }
  : "${GH_TOKEN:?Missing GitHub token}"
  [[ "${GITHUB_REPOSITORY:-}" == aeontune/aeontune ]]
  if [[ "$(jq -r '.suspended' <<< "$service")" == suspended ]]; then
    echo "Test already suspended."; exit 0
  fi
  deploys="$(request "$api/deploys?limit=20")"
  # Read Render metadata, never wake the free instance through its public API.
  if ! COMMIT_SHA="$(jq -er 'select(type == "array") | select(all(.[]; .deploy.status | IN("live", "deactivated", "build_failed", "update_failed", "pre_deploy_failed", "canceled"))) | [.[] | .deploy | select(.status == "live")] | select(length == 1) | .[0].commit.id' <<< "$deploys")"; then
    echo "Live deployment uncertain or another deploy active; leaving test untouched."; exit 0
  fi
  [[ "$COMMIT_SHA" =~ ^[0-9a-f]{40}$ ]]
  main_sha="$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq .object.sha)"
  if [[ "$COMMIT_SHA" == "$main_sha" ]]; then
    echo "Test runs current main; leaving untouched."; exit 0
  fi
  open="$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/pulls?state=open&per_page=100")"
  if jq -e --arg sha "$COMMIT_SHA" 'any(.[][]; .head.sha == $sha)' <<< "$open" >/dev/null; then
    echo "An open PR uses this deployment; leaving untouched."; exit 0
  fi
  closed="$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/pulls?state=closed&base=main&per_page=100")"
  if ! jq -e --arg sha "$COMMIT_SHA" --arg repo "$GITHUB_REPOSITORY" 'any(.[][]; .head.sha == $sha and .head.repo.full_name == $repo)' <<< "$closed" >/dev/null; then
    echo "No closed same-repository PR matches; leaving untouched."; exit 0
  fi
  mode=suspend-if-commit
fi

if [[ "$mode" == suspend-if-commit ]]; then
  [[ "$target" == test ]] || { echo "Production suspension prohibited"; exit 1; }
  : "${COMMIT_SHA:?Missing closed PR SHA}"
  [[ "$COMMIT_SHA" =~ ^[0-9a-f]{40}$ ]]
  if [[ "$(jq -r '.suspended' <<< "$service")" == suspended ]]; then
    echo "Test already suspended."; exit 0
  fi
  # Do not wake the free instance by calling its public version endpoint.
  deploys="$(request "$api/deploys?limit=20")"
  if ! jq -e --arg sha "$COMMIT_SHA" 'type == "array" and ([.[] | .deploy | select(.status == "live")] | length == 1) and any(.[]; .deploy.status == "live" and .deploy.commit.id == $sha) and all(.[]; .deploy.status | IN("live", "deactivated", "build_failed", "update_failed", "pre_deploy_failed", "canceled"))' <<< "$deploys" >/dev/null; then
    echo "No exclusively matching live deployment; leaving test service untouched."; exit 0
  fi
  mode=suspend
fi

if [[ "$mode" == suspend ]]; then
  [[ "$target" == test ]] || { echo "Production suspension prohibited"; exit 1; }
  if [[ "$(jq -r '.suspended' <<< "$service")" != suspended ]]; then
    request -X POST "$api/suspend" >/dev/null
  fi
  for i in {1..20}; do
    service="$(request "$api")"
    if [[ "$(jq -r '.suspended' <<< "$service")" == suspended ]]; then
      echo "Test service suspended."; exit 0
    fi
    sleep 3
  done
  echo "Suspension not confirmed."; exit 1
fi
[[ "$mode" == deploy ]]
: "${COMMIT_SHA:?Missing commit SHA}"
[[ "$COMMIT_SHA" =~ ^[0-9a-f]{40}$ ]]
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
     curl --fail --silent --show-error --max-time 20 "${url%/}/version" |
       jq -e --arg sha "$COMMIT_SHA" --arg name "$name" --arg target "$target" '
         .commitSha == $sha and .apiVersion == 1
         and (.serviceName == $name or ($target == "test" and .serviceName == "aeontune-staging"))
       ' >/dev/null; then
    curl --fail --silent --show-error --max-time 20 "${url%/}/api/v1/capabilities" | jq -e '.apiVersion == 1 and .ai == false' >/dev/null
    session="$(curl --fail --silent --show-error --max-time 20 "${url%/}/api/v1/session")"
    jq -e '.authenticated == false and (.loginAvailable | type == "boolean")' <<< "$session" >/dev/null
    if [[ "$target" == production ]]; then
      jq -e --argjson enabled "$login_expected" '.loginAvailable == $enabled and .previewPath == null' <<< "$session" >/dev/null
      if [[ "$login_expected" == true ]]; then
        redirect="$(curl --silent --show-error --max-time 20 -o /dev/null -w '%{http_code} %{redirect_url}' "${url%/}/auth/google/start")"
        [[ "$redirect" == '303 https://accounts.google.com/'* ]]
      fi
    elif jq -e '.loginAvailable' <<< "$session" >/dev/null; then
      preview_path="$(jq -r '.previewPath // ""' <<< "$session")"
      if [[ -n "$preview_path" ]]; then
        [[ "$preview_path" == "/pr-$PR/" ]]
        root_status="$(curl --silent --show-error --max-time 20 -o /dev/null -w '%{http_code}' "${url%/}/")"
        [[ "$root_status" == 404 ]]
      else
        # Older reviewed builds still serve the test studio from the API host.
        html="$(curl --fail --silent --show-error --max-time 20 "${url%/}/")"
        [[ "$html" == *'<div id="root"></div>'* ]]
      fi
      # Use only the first redirect. Do not visit Google or log the authorization URL.
      redirect="$(curl --silent --show-error --max-time 20 -o /dev/null -w '%{http_code} %{redirect_url}' "${url%/}/auth/google/start")"
      [[ "$redirect" == '303 https://accounts.google.com/'* ]]
    fi
    code="$(curl --silent --show-error --max-time 20 -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "${url%/}/api/v1/compose")"
    [[ "$code" == 503 ]] || { echo "AI security gate not confirmed"; exit 1; }
    echo "Verified $target health, commit, service identity, session and disabled AI."
    exit 0
  fi
  sleep 10
done
echo "Deployment live but public endpoint did not match expected version."
exit 1
