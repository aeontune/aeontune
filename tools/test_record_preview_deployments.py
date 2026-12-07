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


class DeploymentTest(unittest.TestCase):
    def test_records_exact_published_sha(self):
        pr = {
            "state": "open", "base": {"ref": "main"},
            "head": {"sha": SHA, "repo": {"full_name": recorder.REPO}},
        }
        with patch.dict(os.environ, {"GITHUB_RUN_ID": "123"}), patch.object(
            recorder, "api", side_effect=[pr, [[]], {"id": 7, "sha": SHA}, {}]
        ) as api:
            recorder.reconcile({"9": SHA})
            self.assertEqual(api.call_args_list[2].args[1]["ref"], SHA)
            self.assertEqual(api.call_args_list[3].args[1]["state"], "success")
            self.assertEqual(
                api.call_args_list[3].args[1]["environment_url"],
                "https://www.aeontune.com/pr-9/",
            )

    def test_removed_preview_is_inactivated(self):
        old = {
            "environment": "preview-pr-9", "id": 7, "sha": SHA,
            "payload": {"manager": recorder.MARKER},
        }
        with patch.dict(os.environ, {"GITHUB_RUN_ID": "123"}), patch.object(
            recorder, "api", side_effect=[[[old]], [{"state": "success"}], {}]
        ) as api:
            recorder.reconcile({})
            self.assertEqual(api.call_args.args[1]["state"], "inactive")

    def test_closed_pr_not_recorded(self):
        with patch.object(recorder, "api", side_effect=[{"state": "closed"}, [[]]]) as api:
            recorder.reconcile({"9": SHA})
            self.assertEqual(api.call_count, 2)

    def test_invalid_metadata_rejected(self):
        with self.assertRaises(ValueError):
            recorder.reconcile({"../main": SHA})


if __name__ == "__main__":
    unittest.main()
