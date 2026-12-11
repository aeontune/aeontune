import base64
import importlib.util
import json
import os
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    "recorder", Path(__file__).with_name("record-preview-deployments.py")
)
recorder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(recorder)
SHA = "a" * 40
PREVIEW_URL = "https://previews.aeontune.com/pr-9/"
ACTIVE_COMMENT = (
    f"{recorder.COMMENT_MARKER}\n[Open the frontend preview]({PREVIEW_URL}) for commit `aaaaaa`.\n\n"
    "**Test backend**\n\n"
    "Review the changed files manually. The workflow could not determine the test requirements.\n\n"
    f"Preview API: [{recorder.TEST_API}]({recorder.TEST_API})."
)
BOT = {"login": "github-actions[bot]", "type": "Bot"}


class DeploymentTest(unittest.TestCase):
    def test_records_exact_published_sha(self):
        pr = {
            "state": "open", "base": {"ref": "main"},
            "head": {"sha": SHA, "repo": {"full_name": recorder.REPO}},
        }
        with patch.dict(os.environ, {"GITHUB_RUN_ID": "123"}), patch.object(
            recorder, "api", side_effect=[pr, [[]], {"id": 7, "sha": SHA}, {}, [[]], {}]
        ) as api:
            recorder.reconcile({"9": SHA})
            self.assertEqual(api.call_args_list[2].args[1]["ref"], SHA)
            self.assertEqual(api.call_args_list[3].args[1]["state"], "success")
            self.assertEqual(
                api.call_args_list[3].args[1]["environment_url"],
                PREVIEW_URL,
            )
            api.assert_called_with("issues/9/comments", {"body": ACTIVE_COMMENT})

    def test_published_comment_reports_the_migration_requirement(self):
        diff = {"files": [{"filename": "server/migrations/0002-user-roles.sql"}]}
        pr = {
            "state": "open", "base": {"ref": "main", "sha": "b" * 40},
            "head": {"sha": SHA, "repo": {"full_name": recorder.REPO}}, "changed_files": 1,
        }
        with patch.dict(os.environ, {"GITHUB_RUN_ID": "123"}), patch.object(
            recorder, "api", side_effect=[pr, [[]], {"id": 7, "sha": SHA}, {}, diff, [[]], {}]
        ) as api:
            recorder.reconcile({"9": SHA})
            body = api.call_args.args[1]["body"]
            self.assertIn("migrate_database=true", body)
            self.assertIn(PREVIEW_URL, body)
            self.assertIn(recorder.TEST_API, body)

    def test_removed_preview_is_inactivated(self):
        old = {
            "environment": "preview-pr-9", "id": 7, "sha": SHA,
            "payload": {"manager": recorder.MARKER},
        }
        comment = {"id": 8, "body": ACTIVE_COMMENT, "user": BOT}
        with patch.dict(os.environ, {"GITHUB_RUN_ID": "123"}), patch.object(
            recorder, "api", side_effect=[[[old]], [{"state": "success"}], [[comment]], {}, {}]
        ) as api:
            recorder.reconcile({})
            self.assertEqual(api.call_args.args[1]["state"], "inactive")
            self.assertEqual(api.call_args_list[-2].args[0], "issues/comments/8")
            self.assertNotIn(PREVIEW_URL, api.call_args_list[-2].args[1]["body"])

    def test_existing_success_moves_to_the_new_url(self):
        pr = {
            "state": "open", "base": {"ref": "main"},
            "head": {"sha": SHA, "repo": {"full_name": recorder.REPO}},
        }
        deployment = {
            "environment": "preview-pr-9", "id": 7, "sha": SHA,
            "payload": {"manager": recorder.MARKER},
        }
        old_status = {"state": "success", "environment_url": "https://www.aeontune.com/pr-9/"}
        with patch.dict(os.environ, {"GITHUB_RUN_ID": "123"}), patch.object(
            recorder, "api", side_effect=[pr, [[deployment]], [old_status], {}, [[]], {}]
        ) as api:
            recorder.reconcile({"9": SHA})
            self.assertEqual(api.call_args_list[3].args[0], "deployments/7/statuses")
            self.assertEqual(api.call_args_list[3].args[1]["environment_url"], PREVIEW_URL)
            self.assertFalse(any(call.args[0] == "deployments" for call in api.call_args_list))

    def test_existing_comment_is_updated_in_place(self):
        comment = {"id": 8, "body": ACTIVE_COMMENT, "user": BOT}
        with patch.object(recorder, "api", side_effect=[[[], [comment]], {}]) as api:
            recorder.reconcile_comment("9", "b" * 40)
            api.assert_called_with(
                "issues/comments/8",
                {"body": ACTIVE_COMMENT.replace("aaaaaa", "bbbbbb")},
                method="PATCH",
            )

    def test_unchanged_comment_is_not_rewritten(self):
        comment = {"id": 8, "body": ACTIVE_COMMENT, "user": BOT}
        with patch.object(recorder, "api", return_value=[[comment]]) as api:
            recorder.reconcile_comment("9", SHA)
            api.assert_called_once_with("issues/9/comments?per_page=100", paginate=True)

    def test_marker_in_user_comment_does_not_grant_ownership(self):
        comment = {"id": 8, "body": ACTIVE_COMMENT, "user": {"login": "contributor", "type": "User"}}
        with patch.object(recorder, "api", side_effect=[[[comment]], {}]) as api:
            recorder.reconcile_comment("9", SHA)
            api.assert_called_with("issues/9/comments", {"body": ACTIVE_COMMENT})

    def test_removal_without_a_managed_comment_does_not_post(self):
        with patch.object(recorder, "api", return_value=[[]]) as api:
            recorder.reconcile_comment("9", None)
            api.assert_called_once_with("issues/9/comments?per_page=100", paginate=True)

    def test_closed_pr_not_recorded(self):
        with patch.object(recorder, "api", side_effect=[{"state": "closed"}, [[]]]) as api:
            recorder.reconcile({"9": SHA})
            self.assertEqual(api.call_count, 2)

    def test_invalid_metadata_rejected(self):
        with self.assertRaises(ValueError):
            recorder.reconcile({"../main": SHA})


class TestRequirementsTest(unittest.TestCase):
    base = "b" * 40

    def classify(self, files, count=None):
        diff = {"files": files}
        pr = {"base": {"sha": self.base}, "changed_files": len(files) if count is None else count}
        with patch.object(recorder, "api", return_value=diff) as api:
            result = recorder.test_requirements(pr, SHA)
            api.assert_called_once_with(f"compare/{self.base}...{SHA}?per_page=1")
            return result

    def test_frontend_and_documentation_do_not_require_backend_deploy(self):
        self.assertEqual(self.classify([{"filename": "client/App.tsx"}, {"filename": "README.md"}]), "none")

    def test_shared_runtime_code_requires_backend_deploy(self):
        self.assertEqual(self.classify([{"filename": "shared/music.ts"}]), "backend")

    def test_tests_do_not_require_backend_deploy(self):
        self.assertEqual(self.classify([{"filename": "shared/music.test.ts"}]), "none")

    def test_rename_checks_the_previous_migration_path(self):
        self.assertEqual(
            self.classify([{
                "filename": "docs/old.sql", "previous_filename": "server/migrations/0001-auth-storage.sql"
            }]),
            "migration",
        )

    def test_partial_diff_is_reported_as_unknown(self):
        self.assertEqual(self.classify([{"filename": "client/App.tsx"}], count=301), "unknown")

    def test_version_bump_does_not_require_backend_deploy_but_dependency_change_does(self):
        diff = {
            "files": [{"filename": "package.json"}, {"filename": "package-lock.json"}],
            "merge_base_commit": {"sha": "c" * 40},
        }
        pr = {"base": {"sha": self.base}, "changed_files": 2}

        def encoded(data):
            return {"content": base64.b64encode(json.dumps(data).encode()).decode()}

        def classify(dependency):
            responses = [diff]
            for version in ("0.1.9", "0.1.10"):
                responses.append(encoded({"packages": {
                    "": {"version": version},
                    "node_modules/express": {"version": "5.3.0"},
                }}))
            responses.extend([
                encoded({"version": "0.1.9", "dependencies": {"express": "5.3.0"}}),
                encoded({"version": "0.1.10", "dependencies": {"express": dependency}}),
            ])
            with patch.object(recorder, "api", side_effect=responses) as api:
                result = recorder.test_requirements(pr, SHA)
                self.assertEqual(api.call_args_list[1].args[0], f"contents/package-lock.json?ref={'c' * 40}")
                return result

        self.assertEqual(classify("5.3.0"), "none")
        self.assertEqual(classify("5.4.0"), "backend")


if __name__ == "__main__":
    unittest.main()
