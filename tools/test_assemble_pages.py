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
        ):
            with self.subTest(name=name):
                self.assertIn(name, publisher.unpack_preview(archive((name, "ok")), SHA))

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
