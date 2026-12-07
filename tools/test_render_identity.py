"""Regression tests for Render service identity, with no network or credentials."""

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path(__file__).with_name("render-service.sh").resolve()
FAKE_CURL = """#!/usr/bin/env python3
import json
import os
import sys
from pathlib import Path

url = sys.argv[-1]
state = Path(os.environ["MOCK_STATE"])
target_id = os.environ["MOCK_ID"]
root = "https://api.render.com/v1/services/" + target_id
if url == root:
    print(json.dumps({
        "id": target_id, "name": "Different dashboard name",
        "type": "web_service",
        "suspended": "suspended" if state.exists() else "not_suspended",
    }))
elif url == root + "/custom-domains/" + (
    "api-test.aeontune.com" if target_id == "srv-testing" else "api.aeontune.com"
):
    if os.environ["MOCK_DOMAIN"] == "missing":
        sys.exit(22)
    domain = {
        "name": os.environ["MOCK_DOMAIN"],
        "verificationStatus": os.environ["MOCK_VERIFICATION"],
    }
    if os.environ["MOCK_SERVER"] != "absent":
        domain["server"] = {
            "id": target_id if os.environ["MOCK_SERVER"] == "matching" else "srv-other"
        }
    print(json.dumps(domain))
elif url == root + "/suspend" and "POST" in sys.argv:
    state.touch()
    print("{}")
else:
    sys.exit("Unexpected request: " + url)
"""


class RenderIdentityTest(unittest.TestCase):
    def invoke(self, target="test", domain="api-test.aeontune.com", verified="verified", server="matching"):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            fake = root / "curl"
            fake.write_text(FAKE_CURL, encoding="utf-8")
            fake.chmod(0o755)
            state = root / "suspended"
            env = {
                **os.environ,
                "PATH": str(root) + os.pathsep + os.environ["PATH"],
                "RENDER_API_KEY": "mock-only",
                "RENDER_SERVICE_ID": "srv-production",
                "RENDER_TEST_SERVICE_ID": "srv-testing",
                "MOCK_ID": "srv-testing" if target == "test" else "srv-production",
                "MOCK_DOMAIN": domain,
                "MOCK_VERIFICATION": verified,
                "MOCK_SERVER": server,
                "MOCK_STATE": str(state),
            }
            result = subprocess.run(
                ["bash", str(SCRIPT), "suspend", target],
                env=env, capture_output=True, text=True, timeout=10,
            )
            return result, state.exists()

    def test_different_display_name_is_allowed(self):
        result, suspended = self.invoke()
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        self.assertTrue(suspended)

    def test_wrong_domain_is_rejected(self):
        result, suspended = self.invoke(domain="api.aeontune.com")
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(suspended)

    def test_unverified_domain_is_rejected(self):
        result, suspended = self.invoke(verified="unverified")
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(suspended)

    def test_missing_optional_server_is_allowed(self):
        result, suspended = self.invoke(server="absent")
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        self.assertTrue(suspended)

    def test_conflicting_server_is_rejected(self):
        result, suspended = self.invoke(server="conflicting")
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(suspended)

    def test_missing_domain_is_rejected(self):
        result, suspended = self.invoke(domain="missing")
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(suspended)

    def test_production_cannot_be_suspended(self):
        result, suspended = self.invoke(target="production", domain="api.aeontune.com")
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(suspended)


if __name__ == "__main__":
    unittest.main()
