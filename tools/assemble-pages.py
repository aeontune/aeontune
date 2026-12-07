"""Build the Pages site using the trusted production build and static CI artifacts.

Do not execute PR code in this privileged workflow. Same-origin previews are
pre-authentication development only; never publish them alongside live sessions.
"""

import io
import json
import os
import re
import shutil
import stat
import subprocess
import zipfile
from pathlib import Path

REPO = "aeontune/aeontune"
SHA = re.compile(r"[0-9a-f]{40}\Z")
ASSET = re.compile(r"assets/[A-Za-z0-9_-]+\.(?:js|css|woff2?|png|jpg|jpeg|webp|svg)\Z")
MAX_BYTES = 20 * 1024 * 1024


def gh_json(path, paginate=False):
    args = ["gh", "api"]
    if paginate:
        args += ["--paginate", "--slurp"]
    return json.loads(subprocess.check_output(args + [path]))


def unpack_preview(data, sha):
    if not SHA.fullmatch(sha) or len(data) > MAX_BYTES:
        raise ValueError("Invalid artifact size or SHA")
    files = {}
    total = 0
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        for entry in archive.infolist():
            name = entry.filename
            if name == "assets/" and entry.is_dir():
                continue
            if name not in ("index.html", "preview-manifest.json") and not ASSET.fullmatch(name):
                raise ValueError("Unexpected artifact path")
            if (
                entry.is_dir()
                or name in files
                or stat.S_ISLNK(entry.external_attr >> 16)
                or len(files) >= 500
            ):
                raise ValueError("Unexpected artifact entry")
            total += entry.file_size
            if total > MAX_BYTES:
                raise ValueError("Artifact exceeds size limit")
            files[name] = archive.read(entry)
    if json.loads(files["preview-manifest.json"]) != {"schema": 1, "commit": sha}:
        raise ValueError("Unexpected preview manifest")
    if not files.get("index.html"):
        raise ValueError("Missing index")
    return files


def preview_files(pr):
    sha = pr["head"]["sha"]
    number = pr["number"]
    if not SHA.fullmatch(sha) or type(number) is not int or number < 1:
        raise ValueError("Invalid PR metadata")
    runs = gh_json(
        f"repos/{REPO}/actions/workflows/ci.yml/runs?head_sha={sha}&event=pull_request&per_page=1"
    )["workflow_runs"]
    if not runs:
        return None
    run = runs[0]
    if (
        run["conclusion"] != "success"
        or run["head_sha"] != sha
        or (run.get("head_repository") or {}).get("full_name") != REPO
        or run["event"] != "pull_request"
    ):
        return None
    artifacts = gh_json(
        f"repos/{REPO}/actions/runs/{int(run['id'])}/artifacts?per_page=100"
    )["artifacts"]
    matches = [
        a for a in artifacts
        if a["name"] == f"aeontune-preview-{number}-{sha}"
        and not a["expired"]
        and a["size_in_bytes"] <= MAX_BYTES
    ]
    if len(matches) != 1:
        return None
    data = subprocess.check_output(
        ["gh", "api", f"repos/{REPO}/actions/artifacts/{int(matches[0]['id'])}/zip"]
    )
    try:
        return unpack_preview(data, sha)
    except (ValueError, KeyError, zipfile.BadZipFile):
        print(f"PR #{number}: missing or invalid preview artifact")
        return None


def assemble():
    if os.environ.get("GITHUB_REPOSITORY") != REPO or os.environ.get("GITHUB_REF") != "refs/heads/main":
        raise RuntimeError("Publication requires trusted main")
    site = Path("pages-site")
    if site.exists():
        raise RuntimeError("Output directory already exists")
    production = Path("dist")
    if not (production / "index.html").is_file() or not (production / "assets").is_dir():
        raise RuntimeError("Production React build is missing")
    shutil.copytree(production, site)
    links = []
    published = {}
    if os.environ.get("PAGES_PREVIEWS_ENABLED") == "true":
        pages = gh_json(f"repos/{REPO}/pulls?state=open&base=main&per_page=100", paginate=True)
        for page in pages:
            for pr in page:
                if (pr.get("head", {}).get("repo") or {}).get("full_name") != REPO:
                    continue
                files = preview_files(pr)
                if files is None:
                    continue
                number = pr["number"]
                sha = pr["head"]["sha"]
                current = gh_json(f"repos/{REPO}/pulls/{number}")
                if current["state"] != "open" or current["head"]["sha"] != sha:
                    continue
                target = site / f"pr-{number}"
                target.mkdir()
                for filename, data in files.items():
                    dest = target / filename
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(data)
                published[str(number)] = sha
                links.append(
                    f'<li><a href="pr-{number}/">PR #{number}</a> — <code>{sha[:12]}</code> '
                    f'<a href="https://github.com/{REPO}/tree/{sha}">Source</a></li>'
                )
    (site / ".nojekyll").write_text("", encoding="utf-8")
    (site / "previews.html").write_text(
        '<!doctype html><html lang="en"><meta charset="utf-8">'
        '<meta name="robots" content="noindex"><meta name="viewport" content="width=device-width">'
        '<title>AeonTune previews</title><h1>AeonTune development previews</h1>'
        '<p><a href="/">Back to AeonTune</a></p>'
        '<p>Same-repository PR builds. Authentication and AI are not available yet.</p>'
        '<ul>' + "".join(links) + '</ul></html>\n', encoding="utf-8"
    )
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
            output.write("previews=" + json.dumps(published, separators=(",", ":")) + "\n")
    print(f"Assembled {len(links)} preview(s).")
    return published


if __name__ == "__main__":
    assemble()
