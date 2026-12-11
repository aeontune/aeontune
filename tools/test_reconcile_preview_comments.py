import base64
import importlib.util
import json
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    "recorder", Path(__file__).with_name("reconcile-preview-comments.py")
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


class CommentTest(unittest.TestCase):
    issue_url = f"https://api.github.com/repos/{recorder.REPO}/issues/9"
    existing = {"id": 8, "body": ACTIVE_COMMENT, "user": BOT, "issue_url": issue_url}
    active = {
        "state": "open", "base": {"ref": "main"},
        "head": {"sha": SHA, "repo": {"full_name": recorder.REPO}},
    }

    def test_posts_comment_for_exact_published_sha_without_deployment(self):
        with patch.object(recorder, "api", side_effect=[self.active, [[]], {}]) as api:
            recorder.reconcile({"9": SHA})
            self.assertEqual(api.call_count, 3)
            api.assert_called_with("issues/9/comments", {"body": ACTIVE_COMMENT})

    def test_published_comment_reports_the_migration_requirement(self):
        diff = {"files": [{"filename": "server/migrations/0002-user-roles.sql"}]}
        pr = dict(self.active, base={"ref": "main", "sha": "b" * 40}, changed_files=1)
        with patch.object(recorder, "api", side_effect=[pr, [[]], diff, {}]) as api:
            recorder.reconcile({"9": SHA})
            body = api.call_args.args[1]["body"]
            self.assertIn("migrate_database=true", body)
            self.assertIn(PREVIEW_URL, body)
            self.assertIn(recorder.TEST_API, body)

    def test_removed_preview_updates_the_existing_comment_without_a_deployment_record(self):
        with patch.object(recorder, "api", side_effect=[[[], [self.existing]], {}]) as api:
            recorder.reconcile({})
            self.assertEqual(api.call_count, 2)
            self.assertEqual(api.call_args.args[0], "issues/comments/8")
            self.assertEqual(api.call_args.kwargs["method"], "PATCH")
            self.assertNotIn(PREVIEW_URL, api.call_args.args[1]["body"])

    def test_existing_comment_is_updated_in_place(self):
        new_sha = "b" * 40
        pr = dict(self.active, head={"sha": new_sha, "repo": {"full_name": recorder.REPO}})
        with patch.object(recorder, "api", side_effect=[pr, [[self.existing]], {}]) as api:
            recorder.reconcile({"9": new_sha})
            api.assert_called_with(
                "issues/comments/8",
                {"body": ACTIVE_COMMENT.replace("aaaaaa", "bbbbbb")},
                method="PATCH",
            )

    def test_unchanged_comment_is_not_rewritten(self):
        with patch.object(recorder, "api", side_effect=[self.active, [[self.existing]]]) as api:
            recorder.reconcile({"9": SHA})
            self.assertEqual(api.call_count, 2)

    def test_marker_in_user_comment_does_not_grant_ownership(self):
        forged = dict(self.existing, user={"login": "contributor", "type": "User"})
        with patch.object(recorder, "api", side_effect=[self.active, [[forged]], {}]) as api:
            recorder.reconcile({"9": SHA})
            api.assert_called_with("issues/9/comments", {"body": ACTIVE_COMMENT})

    def test_removal_without_a_managed_comment_does_not_post(self):
        with patch.object(recorder, "api", return_value=[[]]) as api:
            recorder.reconcile({})
            api.assert_called_once_with("issues/comments?per_page=100", paginate=True)

    def test_closed_pr_not_recorded(self):
        with patch.object(recorder, "api", side_effect=[{"state": "closed"}, [[]]]) as api:
            recorder.reconcile({"9": SHA})
            self.assertEqual(api.call_count, 2)

    def test_stale_preview_does_not_get_a_link(self):
        pr = dict(self.active, head={"sha": "b" * 40, "repo": {"full_name": recorder.REPO}})
        with patch.object(recorder, "api", side_effect=[pr, [[self.existing]], {}]) as api:
            recorder.reconcile({"9": SHA})
            self.assertNotIn(PREVIEW_URL, api.call_args.args[1]["body"])

    def test_invalid_metadata_rejected(self):
        for number in ("../main", 9):
            with self.subTest(number=number), self.assertRaises(ValueError):
                recorder.reconcile({number: SHA})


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
