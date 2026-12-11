"""Record deployment status and test requirements after a successful Pages deployment."""
import base64
import json
import os
import re
import subprocess

REPO = "aeontune/aeontune"
SHA = re.compile(r"[0-9a-f]{40}\Z")
PR = re.compile(r"[1-9][0-9]*\Z")
ENV = re.compile(r"preview-pr-([1-9][0-9]*)\Z")
MARKER = "aeontune-pages-preview-v1"
COMMENT_MARKER = "<!-- aeontune-pages-preview-v1 -->"
BACKEND_CONFIG = {".nvmrc", "render.yaml", "tsconfig.server.json", "Dockerfile"}
PACKAGE_FILES = {"package.json", "package-lock.json"}
BACKEND_SCRIPTS = {"build:server", "start", "prestart", "poststart", "auth:db"}
BACKEND_BUILD_PACKAGES = {
    "node_modules/typescript", "node_modules/@types/node", "node_modules/@types/express",
    "node_modules/@types/cors", "node_modules/@types/pg",
}
TEST_API = "https://api-test.aeontune.com"


def api(path, payload=None, paginate=False, method="POST"):
    args = ["gh", "api"]
    if paginate:
        args += ["--paginate", "--slurp"]
    if payload is not None:
        args += ["--method", method, "--input", "-"]
    result = subprocess.check_output(
        args + [f"repos/{REPO}/{path}"],
        input=None if payload is None else json.dumps(payload).encode(),
    )
    return json.loads(result)


def owned(deployment):
    payload = deployment.get("payload")
    if isinstance(payload, str):
        try:
            payload = json.loads(payload)
        except ValueError:
            return False
    return isinstance(payload, dict) and payload.get("manager") == MARKER


def status(deployment_id, state, number):
    data = {
        "state": state,
        "description": "Pages preview published" if state == "success" else "Pages preview replaced or removed",
        "auto_inactive": False,
        "log_url": f"https://github.com/{REPO}/actions/runs/{int(os.environ['GITHUB_RUN_ID'])}",
    }
    if state == "success":
        data["environment_url"] = preview_url(number)
    api(f"deployments/{deployment_id}/statuses", data)


def preview_url(number):
    return f"https://previews.aeontune.com/pr-{number}/"


def backend_package_settings(path, revision):
    data = api(f"contents/{path}?ref={revision}")
    document = json.loads(base64.b64decode(data["content"]))
    if path == "package-lock.json":
        return {
            name: package for name, package in document["packages"].items()
            if name and (not package.get("dev") or name in BACKEND_BUILD_PACKAGES)
        }
    return (
        {name: document.get(name) for name in (
            "type", "engines", "dependencies", "optionalDependencies", "overrides",
        )},
        {name: document.get("scripts", {}).get(name) for name in BACKEND_SCRIPTS},
    )


def test_requirements(pr, sha):
    """Classify an immutable PR diff. Report uncertainty when GitHub omits files."""
    try:
        base = pr["base"]["sha"]
        if not SHA.fullmatch(base):
            return "unknown"
        diff = api(f"compare/{base}...{sha}?per_page=1")
        files = diff["files"]
        if not isinstance(files, list) or len(files) != pr["changed_files"]:
            return "unknown"
        paths = {file["filename"] for file in files}
        paths.update(file["previous_filename"] for file in files if "previous_filename" in file)
        if any(path.startswith("server/migrations/") and path.endswith(".sql") for path in paths):
            return "migration"
        if paths & BACKEND_CONFIG or any(
            path.startswith(("server/", "shared/")) and not path.endswith((".test.ts", ".md"))
            for path in paths
        ):
            return "backend"
        if paths & PACKAGE_FILES:
            merge_base = diff["merge_base_commit"]["sha"]
            if not SHA.fullmatch(merge_base):
                return "unknown"
            for path in sorted(paths & PACKAGE_FILES):
                if backend_package_settings(path, merge_base) != backend_package_settings(path, sha):
                    return "backend"
        return "none"
    except (KeyError, ValueError, TypeError, subprocess.CalledProcessError):
        return "unknown"


def reconcile_comment(number, sha, requirements="unknown"):
    path = f"issues/{number}/comments"
    body = (
        f"[Open the frontend preview]({preview_url(number)}) for commit `{sha[:6]}`."
        if sha else "There is no current frontend preview for this pull request."
    )
    if sha:
        summary = {
            "migration": "Review the SQL changes, then run a test migration and deploy this PR with "
                         "`migrate_database=true`.",
            "backend": "Deploy this PR to the test API. No SQL migration changes detected.",
            "none": "No new test API deployment or SQL migration detected for this PR.",
            "unknown": "Review the changed files manually. The workflow could not determine the test requirements.",
        }[requirements]
        body += f"\n\n**Test backend**\n\n{summary}\n\nPreview API: [{TEST_API}]({TEST_API})."
    body = f"{COMMENT_MARKER}\n{body}"
    for page in api(f"{path}?per_page=100", paginate=True):
        for comment in page:
            user = comment.get("user") or {}
            existing = comment.get("body") or ""
            if (
                user.get("login") == "github-actions[bot]" and user.get("type") == "Bot"
                and existing.splitlines()[:1] == [COMMENT_MARKER]
            ):
                if existing != body:
                    api(f"issues/comments/{int(comment['id'])}", {"body": body}, method="PATCH")
                return
    if sha:
        api(path, {"body": body})


def reconcile(published):
    if not isinstance(published, dict) or any(
        not isinstance(sha, str) or not PR.fullmatch(number) or not SHA.fullmatch(sha)
        for number, sha in published.items()
    ):
        raise ValueError("Invalid published preview metadata")
    # Use only metadata produced by trusted assembly. Recheck current PR state.
    current = {}
    for number, sha in published.items():
        pr = api(f"pulls/{number}")
        if (
            pr["state"] == "open" and pr["base"]["ref"] == "main"
            and pr["head"]["sha"] == sha
            and (pr["head"].get("repo") or {}).get("full_name") == REPO
        ):
            current[number] = pr
    existing = {}
    for page in api("deployments?per_page=100", paginate=True):
        for deployment in page:
            match = ENV.fullmatch(deployment.get("environment", ""))
            if match and owned(deployment):
                existing.setdefault(match[1], []).append(deployment)

    for number in set(existing) | set(current):
        sha = published[number] if number in current else None
        keep = None
        deployments = existing.get(number, [])
        for deployment in deployments:
            deployment_id = int(deployment["id"])
            statuses = api(f"deployments/{deployment_id}/statuses?per_page=1")
            latest = statuses[0]["state"] if statuses else None
            if keep is None and sha and deployment["sha"] == sha and latest == "success":
                keep = deployment_id
                if statuses[0].get("environment_url") != preview_url(number):
                    status(deployment_id, "success", number)
            elif latest != "inactive":
                if not sha:
                    reconcile_comment(number, None)
                status(deployment_id, "inactive", number)
        if sha and keep is None:
            deployment = api("deployments", {
                "ref": sha,
                "environment": f"preview-pr-{number}",
                "description": f"Pages preview PR #{number}",
                "auto_merge": False,
                "required_contexts": [],
                "transient_environment": True,
                "production_environment": False,
                "payload": {"manager": MARKER},
            })
            if deployment["sha"] != sha:
                raise RuntimeError("Deployment SHA mismatch")
            status(int(deployment["id"]), "success", number)
        if sha:
            reconcile_comment(number, sha, test_requirements(current[number], sha))


if __name__ == "__main__":
    if os.environ.get("GITHUB_REPOSITORY") != REPO or os.environ.get("GITHUB_REF") != "refs/heads/main":
        raise RuntimeError("Deployment recording requires trusted main")
    reconcile(json.loads(os.environ["PUBLISHED_PREVIEWS"]))
