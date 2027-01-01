import contextlib
import importlib.util
import io
import json
import os
import tempfile
import unittest
import zipfile
from unittest.mock import patch
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "publisher", Path(__file__).with_name("assemble-pages.py")
)
publisher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publisher)
SHA = "a" * 40
ROOT = Path(__file__).resolve().parent.parent


def archive(extra=None, commit=SHA):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as z:
        z.writestr("index.html", "<html>preview</html>")
        z.writestr("assets/index-123.js", "/* test */")
        z.writestr("preview-manifest.json", json.dumps({"schema": 1, "commit": commit}))
        if extra:
            z.writestr(*extra)
    return buffer.getvalue()


class PreviewTest(unittest.TestCase):
    def test_assemble_preview_site_without_production_assets(self):
        with tempfile.TemporaryDirectory() as directory:
            previous = Path.cwd()
            try:
                os.chdir(directory)
                Path("dist/assets").mkdir(parents=True)
                Path("dist/index.html").write_text(
                    '<link rel="stylesheet" href="/assets/main.css">', encoding="utf-8"
                )
                Path("dist/assets/main.css").write_text("body {}", encoding="utf-8")
                head = {"sha": SHA, "repo": {"full_name": publisher.REPO}}
                pr = {"number": 9, "head": head, "state": "open"}
                with patch.dict(os.environ, {
                    "GITHUB_REPOSITORY": publisher.REPO,
                    "GITHUB_REF": "refs/heads/main",
                    "PAGES_PREVIEWS_ENABLED": "true",
                }), patch.object(publisher, "gh_json", side_effect=[[[pr]], pr]), patch.object(
                    publisher, "preview_files", return_value=publisher.unpack_preview(archive(), SHA)
                ):
                    published = publisher.assemble()
                self.assertEqual(published, {"9": SHA})
                self.assertIn("pr-9/", Path("pages-site/index.html").read_text())
                self.assertFalse(Path("pages-site/assets").exists())
                self.assertFalse(Path("pages-site/CNAME").exists())
                self.assertTrue(Path("pages-site/pr-9/index.html").is_file())
                self.assertIn("pr-9/", Path("pages-site/previews.html").read_text())
                self.assertEqual(json.loads(Path("pages-site/preview-set.json").read_text()), published)
            finally:
                os.chdir(previous)

    def test_untrusted_branch_fails_closed(self):
        with tempfile.TemporaryDirectory() as directory:
            previous = Path.cwd()
            try:
                os.chdir(directory)
                with patch.dict(os.environ, {
                    "GITHUB_REPOSITORY": publisher.REPO,
                    "GITHUB_REF": "refs/heads/another-branch",
                }), self.assertRaises(RuntimeError):
                    publisher.assemble()
                self.assertFalse(Path("pages-site").exists())
            finally:
                os.chdir(previous)

    def test_valid(self):
        self.assertIn("assets/index-123.js", publisher.unpack_preview(archive(), SHA))

    def test_content_site_with_app(self):
        for name in (
            "privacy/index.html", "app/index.html", "404.html",
            "app/assets/index-123.js", "assets/Layout.Bh-t7eRO.css",
            "assets/tuoni-kit.CPhi11yB.mp3",
        ):
            with self.subTest(name=name):
                self.assertIn(name, publisher.unpack_preview(archive((name, "ok")), SHA))

    def test_assets_of_other_kinds_are_refused(self):
        # The list of kinds is explicit. mp3 is the only audio in it.
        for name in (
            "assets/sample.wav", "assets/sample.ogg", "assets/sample.mp4", "assets/page.html",
            "assets/data.json", "assets/index.js.map", "assets/module.wasm", "assets/sample.MP3",
            "assets/sample.mp3x", "assets/mp3", "samples/sample.mp3", "sample.mp3",
            "assets/samples/sample.mp3",
        ):
            with self.subTest(name=name), self.assertRaises(ValueError):
                publisher.unpack_preview(archive((name, "bad")), SHA)

    def test_every_asset_of_the_site_is_a_kind_that_is_published(self):
        # Astro emits a file of site/src/assets as assets/<name>.<hash>.<extension>. A kind that
        # the check refuses stops the preview of every pull request, as the mp3 samples did.
        sources = [path for path in (ROOT / "site/src/assets").rglob("*") if path.is_file()]
        self.assertIn(".mp3", {path.suffix for path in sources})
        for path in sources:
            name = f"assets/{path.stem}.CPhi11yB{path.suffix}"
            with self.subTest(source=path.relative_to(ROOT).as_posix()):
                self.assertRegex(name, publisher.ASSET)

    def test_rejection_names_the_path(self):
        with self.assertRaisesRegex(ValueError, r"Unexpected artifact path 'assets/sample\.wav'"):
            publisher.unpack_preview(archive(("assets/sample.wav", "bad")), SHA)

    def test_rejection_is_reported_on_one_line(self):
        head = {"sha": SHA, "repo": {"full_name": publisher.REPO}}
        run = {
            "id": 1, "conclusion": "success", "head_sha": SHA, "event": "pull_request",
            "head_repository": {"full_name": publisher.REPO},
        }
        artifact = {"id": 2, "name": f"aeontune-preview-9-{SHA}", "expired": False, "size_in_bytes": 1}
        data = archive(("assets/x\n::error::injected%0A.wav", "bad"))
        output = io.StringIO()
        with patch.object(
            publisher, "gh_json", side_effect=[{"workflow_runs": [run]}, {"artifacts": [artifact]}]
        ), patch.object(publisher.subprocess, "check_output", return_value=data), \
                contextlib.redirect_stdout(output):
            self.assertIsNone(publisher.preview_files({"number": 9, "head": head}))
        lines = output.getvalue().splitlines()
        self.assertEqual(len(lines), 1)
        self.assertTrue(lines[0].startswith("::warning title=Preview of PR 9 not published::PR #9: "))
        self.assertIn("Unexpected artifact path 'assets/x\\n::error::injected%250A.wav'", lines[0])

    def test_missing_artifact_is_reported(self):
        head = {"sha": SHA, "repo": {"full_name": publisher.REPO}}
        run = {
            "id": 1, "conclusion": "success", "head_sha": SHA, "event": "pull_request",
            "head_repository": {"full_name": publisher.REPO},
        }
        output = io.StringIO()
        with patch.object(
            publisher, "gh_json", side_effect=[{"workflow_runs": [run]}, {"artifacts": []}]
        ), contextlib.redirect_stdout(output):
            self.assertIsNone(publisher.preview_files({"number": 9, "head": head}))
        self.assertIn("PR #9: CI passed, but its preview artifact is missing", output.getvalue())

    def test_check_of_a_built_directory(self):
        with tempfile.TemporaryDirectory() as directory:
            dist = Path(directory)
            (dist / "assets").mkdir()
            (dist / "instruments").mkdir()
            (dist / "index.html").write_text("<html>preview</html>", encoding="utf-8")
            (dist / "instruments/index.html").write_text("<html>page</html>", encoding="utf-8")
            (dist / "assets/sample.CPhi11yB.mp3").write_bytes(b"ID3")
            manifest = json.dumps({"schema": 1, "commit": SHA})
            (dist / "preview-manifest.json").write_text(manifest, encoding="utf-8")
            self.assertEqual(len(publisher.check_directory(dist, SHA)), 4)
            (dist / "assets/sample.wav").write_bytes(b"RIFF")
            with self.assertRaisesRegex(ValueError, r"assets/sample\.wav"):
                publisher.check_directory(dist, SHA)

    def test_path_escape(self):
        for name in (
            "../index.html", "/index.html", "app/../index.html", "app//index.html",
            ".git/index.html", "a/b/c/d/index.html", "app/other.html", "assets/.hidden.js",
            "../CNAME", ".git/config", "assets/../../index.html", ".github/workflows/x.yml"):
            with self.subTest(name=name), self.assertRaises(ValueError):
                publisher.unpack_preview(archive((name, "bad")), SHA)

    def test_wrong_commit(self):
        with self.assertRaises(ValueError):
            publisher.unpack_preview(archive(commit="b" * 40), SHA)

    def test_oversize(self):
        with self.assertRaises(ValueError):
            publisher.unpack_preview(archive(("assets/large.js", b"x" * publisher.MAX_BYTES)), SHA)


if __name__ == "__main__":
    unittest.main()
