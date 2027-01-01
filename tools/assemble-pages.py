"""Assemble the isolated preview site from validated static CI artifacts."""

import io
import json
import os
import re
import stat
import subprocess
import sys
import zipfile
from pathlib import Path

REPO = "aeontune/aeontune"
SHA = re.compile(r"[0-9a-f]{40}\Z")
# Every kind of file that a build may put under assets/ is named here. A kind that is missing stops
# the whole preview, so a new one is added here, with a test, in the change that starts to emit it.
# mp3 is the samples of the Instruments page.
ASSET = re.compile(
    r"(?:app/)?assets/[A-Za-z0-9_-][A-Za-z0-9._-]*\.(?:js|css|woff2?|png|jpg|jpeg|webp|svg|mp3)\Z"
)
# The content site has one index.html per page. The app is in app/.
PAGE = re.compile(r"(?:(?:[a-z0-9]+(?:-[a-z0-9]+)*/){0,3}index|404)\.html\Z")
DIRECTORY = re.compile(r"(?:[a-z0-9]+(?:-[a-z0-9]+)*/){1,3}\Z")
MAX_BYTES = 20 * 1024 * 1024


def gh_json(path, paginate=False):
    args = ["gh", "api"]
    if paginate:
        args += ["--paginate", "--slurp"]
    return json.loads(subprocess.check_output(args + [path]))


def shown(name):
    """A path from an artifact, safe to print: one line of ASCII, cut short."""
    return ascii(name)[:200]


def warn(number, reason):
    # A workflow command, so the reason is also an annotation on the summary of the green run.
    # The reason may quote a path of the artifact: it stays on one line and cannot end the command.
    reason = reason.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")
    print(f"::warning title=Preview of PR {number} not published::PR #{number}: {reason}")


def unpack_preview(data, sha):
    if not SHA.fullmatch(sha) or len(data) > MAX_BYTES:
        raise ValueError("Invalid artifact size or SHA")
    files = {}
    total = 0
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        for entry in archive.infolist():
            name = entry.filename
            if entry.is_dir() and DIRECTORY.fullmatch(name):
                continue
            if (
                name != "preview-manifest.json"
                and not PAGE.fullmatch(name)
                and not ASSET.fullmatch(name)
            ):
                raise ValueError(f"Unexpected artifact path {shown(name)}")
            if (
                entry.is_dir()
                or name in files
                or stat.S_ISLNK(entry.external_attr >> 16)
                or len(files) >= 500
            ):
                raise ValueError(f"Unexpected artifact entry {shown(name)}")
            total += entry.file_size
            if total > MAX_BYTES:
                raise ValueError("Artifact exceeds size limit")
            files[name] = archive.read(entry)
    if "preview-manifest.json" not in files:
        raise ValueError("Missing preview manifest")
    if json.loads(files["preview-manifest.json"]) != {"schema": 1, "commit": sha}:
        raise ValueError("Unexpected preview manifest")
    if not files.get("index.html"):
        raise ValueError("Missing index")
    return files


def check_directory(directory, sha):
    """Run the checks of publication over a built preview, as CI does before it uploads one."""
    root = Path(directory)
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(root.rglob("*")):
            if path.is_file():
                archive.write(path, path.relative_to(root).as_posix())
    return unpack_preview(buffer.getvalue(), sha)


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
        warn(number, "CI passed, but its preview artifact is missing, expired or over the size limit")
        return None
    data = subprocess.check_output(
        ["gh", "api", f"repos/{REPO}/actions/artifacts/{int(matches[0]['id'])}/zip"]
    )
    try:
        return unpack_preview(data, sha)
    except (ValueError, KeyError, zipfile.BadZipFile) as error:
        warn(number, f"invalid preview artifact: {error}")
        return None


def assemble():
    if os.environ.get("GITHUB_REPOSITORY") != REPO or os.environ.get("GITHUB_REF") != "refs/heads/main":
        raise RuntimeError("Publication requires trusted main")
    site = Path("pages-site")
    if site.exists():
        raise RuntimeError("Output directory already exists")
    site.mkdir()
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
    index = (
        '<!doctype html><html lang="en"><meta charset="utf-8">'
        '<meta name="robots" content="noindex"><meta name="viewport" content="width=device-width">'
        '<title>AeonTune previews</title><h1>AeonTune development previews</h1>'
        '<p><a href="https://aeontune.com/">Back to AeonTune</a></p>'
        '<p>Same-repository PR builds for development and testing.</p>'
        '<ul>' + "".join(links) + '</ul></html>\n'
    )
    for filename in ("index.html", "previews.html"):
        (site / filename).write_text(index, encoding="utf-8")
    published_json = json.dumps(published, sort_keys=True, separators=(",", ":"))
    (site / "preview-set.json").write_text(published_json + "\n", encoding="utf-8")
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
            output.write("previews=" + published_json + "\n")
    print(f"Assembled {len(links)} preview(s).")
    return published


if __name__ == "__main__":
    if sys.argv[1:2] == ["--check"] and len(sys.argv) == 4:
        try:
            checked = check_directory(sys.argv[2], sys.argv[3])
        except (ValueError, KeyError, zipfile.BadZipFile) as error:
            sys.exit(f"This preview would not be published: {error}")
        print(f"{len(checked)} files pass the checks of publication.")
    elif len(sys.argv) == 1:
        assemble()
    else:
        sys.exit("Usage: assemble-pages.py [--check <directory> <commit>]")
