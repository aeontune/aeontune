"""Update managed PR comments after a successful Pages publication."""
import base64
import json
import os
import re
import subprocess

REPO = "aeontune/aeontune"
SHA = re.compile(r"[0-9a-f]{40}\Z")
PR = re.compile(r"[1-9][0-9]*\Z")
ISSUE_URL = re.compile(rf"https://api\.github\.com/repos/{re.escape(REPO)}/issues/([1-9][0-9]*)\Z")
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


def reconcile_comment(number, sha, comment, requirements="unknown"):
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
    if comment:
        if comment["body"] != body:
            api(f"issues/comments/{int(comment['id'])}", {"body": body}, method="PATCH")
    elif sha:
        api(f"issues/{number}/comments", {"body": body})


def managed_comments():
    existing = {}
    for page in api("issues/comments?per_page=100", paginate=True):
        for comment in page:
            user = comment.get("user") or {}
            body = comment.get("body") or ""
            if (
                user.get("login") != "github-actions[bot]" or user.get("type") != "Bot"
                or body.splitlines()[:1] != [COMMENT_MARKER]
            ):
                continue
            issue = ISSUE_URL.fullmatch(comment.get("issue_url") or "")
            if issue:
                existing.setdefault(issue[1], comment)
    return existing


def reconcile(published):
    if not isinstance(published, dict) or any(
        not isinstance(number, str) or not PR.fullmatch(number)
        or not isinstance(sha, str) or not SHA.fullmatch(sha)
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
    existing = managed_comments()
    for number, pr in current.items():
        sha = published[number]
        reconcile_comment(number, sha, existing.get(number), test_requirements(pr, sha))
    for number in existing.keys() - current.keys():
        reconcile_comment(number, None, existing[number])


if __name__ == "__main__":
    if os.environ.get("GITHUB_REPOSITORY") != REPO or os.environ.get("GITHUB_REF") != "refs/heads/main":
        raise RuntimeError("Preview comment reconciliation requires trusted main")
    reconcile(json.loads(os.environ["PUBLISHED_PREVIEWS"]))
