import importlib.util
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
PREVIEW_URL = "https://www.aeontune.com/pr-9/"
ACTIVE_COMMENT = (
    f"{recorder.COMMENT_MARKER}\n[Open the frontend preview]({PREVIEW_URL}) for commit `aaaaaa`."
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


if __name__ == "__main__":
    unittest.main()
