import importlib.util
import io
import json
import unittest
import zipfile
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
    def test_valid(self):
        self.assertIn("assets/index-123.js", publisher.unpack_preview(archive(), SHA))

    def test_path_escape(self):
        for name in ("../CNAME", ".git/config", "assets/../../index.html", ".github/workflows/x.yml"):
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
