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
elif url.startswith(root + "/env-vars/"):
    if url.endswith("/AUTH_PRODUCTION_ENABLED"):
        if os.environ["MOCK_PRODUCTION_AUTH"] == "true":
            print('{"value":"true"}')
            print("200")
        else:
            print("404")
    elif url.endswith(("/AUTH_TEST_REVIEWED_SHA", "/AUTH_TEST_PREVIEW_PR")):
        sha = url.endswith("/AUTH_TEST_REVIEWED_SHA")
        pin = state.with_name("reviewed-sha" if sha else "reviewed-pr")
        if "PUT" in sys.argv:
            if os.environ["MOCK_PIN_WRITE_FAIL"] == "true":
                sys.exit(22)
            changed = json.loads(sys.argv[sys.argv.index("-d") + 1])
            assert changed == {"value": os.environ["COMMIT_SHA" if sha else "PR"]}
            pin.write_text(changed["value"])
        else:
            print(json.dumps({"value": pin.read_text() if pin.exists() else os.environ["MOCK_AUTH_REVIEWED_SHA" if sha else "MOCK_AUTH_REVIEWED_PR"]}))
    else:
        print(os.environ["MOCK_AUTH_SETTING_STATUS"] if url.endswith("/GOOGLE_CLIENT_SECRET") else "404")
elif url == root + "/deploys" and "POST" in sys.argv:
    print('{"id":"dep-mock"}')
elif url == root + "/deploys/dep-mock":
    print('{"status":"live"}')
elif url == os.environ["MOCK_PUBLIC_URL"] + "/health":
    print('{"status":"ok"}')
elif url == os.environ["MOCK_PUBLIC_URL"] + "/version":
    print(json.dumps({
        "commitSha": os.environ["MOCK_PUBLIC_SHA"], "apiVersion": 1,
        "serviceName": os.environ["MOCK_PUBLIC_NAME"],
    }))
elif url == os.environ["MOCK_PUBLIC_URL"] + "/api/v1/capabilities":
    print('{"apiVersion":1,"ai":false}')
elif url == os.environ["MOCK_PUBLIC_URL"] + "/api/v1/session":
    session = {"authenticated": False, "loginAvailable": os.environ["MOCK_LOGIN_AVAILABLE"] == "true"}
    if os.environ["MOCK_PREVIEW_PATH"]:
        session["previewPath"] = os.environ["MOCK_PREVIEW_PATH"]
    print(json.dumps(session))
elif url == os.environ["MOCK_PUBLIC_URL"] + "/":
    print(os.environ['MOCK_ROOT_STATUS'] if os.environ['MOCK_PREVIEW_PATH'] else '<div id="root"></div>')
elif url == os.environ["MOCK_PUBLIC_URL"] + "/auth/google/start":
    print(os.environ["MOCK_LOGIN_REDIRECT"])
elif url == os.environ["MOCK_PUBLIC_URL"] + "/api/v1/compose" and "POST" in sys.argv:
    print(os.environ["MOCK_COMPOSE_STATUS"])
else:
    sys.exit("Unexpected request: " + url)
"""


class RenderIdentityTest(unittest.TestCase):
    def invoke(
        self, target="test", domain="api-test.aeontune.com", verified="verified", server="matching",
        operation="suspend", public_name="Different dashboard name", public_sha="a" * 40,
        compose_status="503", auth_setting_status="404", auth_reviewed_sha="", pull_request="false",
        login_available="false", login_redirect="303 https://accounts.google.com/o/oauth2/v2/auth",
        authorize_reviewed="false", pin_write_fail="false", auth_reviewed_pr="35",
        preview_path="", root_status="404", production_auth="false",
    ):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            fake = root / "curl"
            fake.write_text(FAKE_CURL, encoding="utf-8")
            fake.chmod(0o755)
            sleep = root / "sleep"
            sleep.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
            sleep.chmod(0o755)
            state = root / "suspended"
            url = "https://" + ("api-test.aeontune.com" if target == "test" else "api.aeontune.com")
            env = {
                **os.environ,
                "PATH": str(root) + os.pathsep + os.environ["PATH"],
                "RENDER_API_KEY": "mock-only",
                "RENDER_SERVICE_ID": "srv-production",
                "MOCK_PRODUCTION_AUTH": production_auth,
                "RENDER_TEST_SERVICE_ID": "srv-testing",
                "MOCK_ID": "srv-testing" if target == "test" else "srv-production",
                "MOCK_DOMAIN": domain,
                "MOCK_VERIFICATION": verified,
                "MOCK_SERVER": server,
                "MOCK_STATE": str(state),
                "API_URL": url,
                "API_TEST_URL": url,
                "COMMIT_SHA": "a" * 40,
                "MOCK_PUBLIC_URL": url,
                "MOCK_PUBLIC_NAME": public_name,
                "MOCK_PUBLIC_SHA": public_sha,
                "MOCK_COMPOSE_STATUS": compose_status,
                "MOCK_AUTH_SETTING_STATUS": auth_setting_status,
                "MOCK_AUTH_REVIEWED_SHA": auth_reviewed_sha,
                "PR_DEPLOY": pull_request,
                "PR": "35",
                "MOCK_AUTH_REVIEWED_PR": auth_reviewed_pr,
                "MOCK_PREVIEW_PATH": preview_path,
                "MOCK_ROOT_STATUS": root_status,
                "AUTHORIZE_REVIEWED_PR": authorize_reviewed,
                "MOCK_PIN_WRITE_FAIL": pin_write_fail,
                "MOCK_LOGIN_AVAILABLE": login_available,
                "MOCK_LOGIN_REDIRECT": login_redirect,
            }
            result = subprocess.run(
                ["bash", str(SCRIPT), operation, target],
                env=env, capture_output=True, text=True, timeout=10,
            )
            return result, state.exists()

    def test_different_display_name_is_allowed(self):
        result, suspended = self.invoke()
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        self.assertTrue(suspended)

    def test_pr_deploy_guard_allows_unconfigured_service(self):
        result, _ = self.invoke(operation="check-pr-deploy")
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)

    def test_pr_deploy_guard_blocks_configured_service(self):
        result, _ = self.invoke(operation="check-pr-deploy", auth_setting_status="200")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Manually deploy the reviewed PR commit first", result.stdout)

    def test_manual_preflight_does_not_change_the_pin(self):
        result, _ = self.invoke(
            operation="check-pr-deploy", auth_setting_status="200", authorize_reviewed="true",
            pin_write_fail="true",
        )
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        self.assertIn("will authorize the exact reviewed PR commit", result.stdout)

    def test_manual_deploy_updates_the_pin_before_deploy(self):
        result, _ = self.invoke(
            operation="deploy", auth_setting_status="200", authorize_reviewed="true",
            public_name="aeontune-staging", pull_request="true",
        )
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        self.assertLess(result.stdout.index("Authorized the exact reviewed PR"), result.stdout.index("Requested test deployment"))

    def test_reviewed_preview_routing_and_api_only_smoke_check(self):
        options = dict(
            operation="deploy", auth_setting_status="200", authorize_reviewed="true",
            auth_reviewed_pr="18", auth_reviewed_sha="a" * 40,
            public_name="aeontune-staging", pull_request="true", login_available="true",
        )
        result, _ = self.invoke(**options, preview_path="/pr-35/")
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        self.assertIn("Authorized the exact reviewed PR", result.stdout)
        result, _ = self.invoke(**options, preview_path="/pr-25/")
        self.assertNotEqual(result.returncode, 0)
        result, _ = self.invoke(**options, preview_path="/pr-35/", root_status="200")
        self.assertNotEqual(result.returncode, 0)

    def test_manual_deploy_stops_when_render_rejects_the_pin(self):
        result, _ = self.invoke(
            operation="deploy", auth_setting_status="200", authorize_reviewed="true",
            public_name="aeontune-staging", pull_request="true", pin_write_fail="true",
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("Requested test deployment", result.stdout)

    def test_pr_deploy_guard_accepts_only_the_pinned_commit_with_credentials(self):
        for approved_sha, success in (("a" * 40, True), ("b" * 40, False)):
            with self.subTest(approved_sha=approved_sha):
                result, _ = self.invoke(
                    operation="check-pr-deploy", auth_setting_status="200", auth_reviewed_sha=approved_sha,
                )
                self.assertEqual(result.returncode == 0, success, result.stdout)

    def test_pr_deploy_guard_fails_closed_for_api_errors(self):
        result, _ = self.invoke(operation="check-pr-deploy", auth_setting_status="403")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Could not verify hosted sign-in is unconfigured", result.stdout)

    def test_pr_deploy_rechecks_before_requesting_a_deploy(self):
        result, _ = self.invoke(operation="deploy", auth_setting_status="200", pull_request="true")
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("Requested test deployment", result.stdout)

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

    def test_test_deploy_accepts_current_staging_name(self):
        result, _ = self.invoke(operation="deploy", public_name="aeontune-staging")
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        self.assertIn("Verified test health, commit, service identity, session and disabled AI.", result.stdout)

    def test_test_deploy_verifies_hosted_sign_in_redirect(self):
        options = dict(operation="deploy", public_name="aeontune-staging", login_available="true")
        result, _ = self.invoke(**options)
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        result, _ = self.invoke(**options, login_redirect="303 https://wrong.example/")
        self.assertNotEqual(result.returncode, 0)

    def test_production_smoke_requires_sign_in_to_remain_disabled(self):
        result, _ = self.invoke(
            target="production", domain="api.aeontune.com", operation="deploy", login_available="true",
        )
        self.assertNotEqual(result.returncode, 0)

    def test_production_smoke_checks_the_enabled_sign_in(self):
        options = dict(target="production", domain="api.aeontune.com", operation="deploy",
                       production_auth="true", login_available="true")
        result, _ = self.invoke(**options)
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        result, _ = self.invoke(**options, preview_path="/pr-35/")
        self.assertNotEqual(result.returncode, 0)

    def test_production_deploy_rejects_staging_name(self):
        result, _ = self.invoke(
            target="production", domain="api.aeontune.com",
            operation="deploy", public_name="aeontune-staging",
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Deployment live but public endpoint did not match expected version.", result.stdout)

    def test_test_deploy_rejects_wrong_commit_even_with_staging_name(self):
        result, _ = self.invoke(
            operation="deploy", public_name="aeontune-staging", public_sha="b" * 40,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Deployment live but public endpoint did not match expected version.", result.stdout)

    def test_test_deploy_still_requires_disabled_compose(self):
        result, _ = self.invoke(
            operation="deploy", public_name="aeontune-staging", compose_status="200",
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("AI security gate not confirmed", result.stdout)


if __name__ == "__main__":
    unittest.main()
