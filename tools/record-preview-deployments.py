"""Record deployment status and preview links after a successful Pages deployment."""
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
    return f"https://www.aeontune.com/pr-{number}/"


def reconcile_comment(number, sha):
    path = f"issues/{number}/comments"
    body = (
        f"[Open the frontend preview]({preview_url(number)}) for commit `{sha[:6]}`."
        if sha else "There is no current frontend preview for this pull request."
    )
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
            current[number] = sha
    existing = {}
    for page in api("deployments?per_page=100", paginate=True):
        for deployment in page:
            match = ENV.fullmatch(deployment.get("environment", ""))
            if match and owned(deployment):
                existing.setdefault(match[1], []).append(deployment)

    for number in set(existing) | set(current):
        sha = current.get(number)
        keep = None
        deployments = existing.get(number, [])
        for deployment in deployments:
            deployment_id = int(deployment["id"])
            statuses = api(f"deployments/{deployment_id}/statuses?per_page=1")
            latest = statuses[0]["state"] if statuses else None
            if keep is None and sha and deployment["sha"] == sha and latest == "success":
                keep = deployment_id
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
            reconcile_comment(number, sha)


if __name__ == "__main__":
    if os.environ.get("GITHUB_REPOSITORY") != REPO or os.environ.get("GITHUB_REF") != "refs/heads/main":
        raise RuntimeError("Deployment recording requires trusted main")
    reconcile(json.loads(os.environ["PUBLISHED_PREVIEWS"]))
