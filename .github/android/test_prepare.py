"""Offline regression checks for the cloud signing gate. No signing material required."""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import prepare


class SigningGate(unittest.TestCase):
    def setUp(self):
        self.base = dict(version='0.8.0', code=12, revision=0)
        self.next = dict(version='0.8.0', code=13, revision=1)

    def test_only_immediate_successor(self):
        prepare.check_build(self.next, self.base, False)
        prepare.check_build(dict(version='0.8.0', code=14, revision=2), self.next, False)
        for override in [dict(version='0.9.0'), dict(revision=True), dict(code=12),
                         dict(code=14, revision=2), dict(code=12, revision=0)]:
            with self.subTest(override=override), self.assertRaises(ValueError):
                prepare.check_build(self.next | override, self.base, False)

    def test_rehearsal_is_base_only(self):
        prepare.check_build(self.base, None, True)
        with self.assertRaises(ValueError):
            prepare.check_build(self.next, None, True)

    def test_only_successful_main_build_and_no_artifact_means_skip(self):
        run = dict(head_repository={'full_name':prepare.REPO}, head_branch='main', conclusion='success',
                   event='schedule', path=prepare.WORKFLOW, head_sha=prepare.BASE, id=1, run_attempt=1)
        with tempfile.TemporaryDirectory() as tmp:
            event = Path(tmp) / 'event.json'
            with patch.dict(os.environ, GITHUB_EVENT_PATH=str(event), GITHUB_EVENT_NAME='workflow_run'), \
                    patch.object(prepare, 'get', return_value='{"artifacts":[]}') as gh:
                for override in [dict(head_repository={'full_name':'another/fork'}), dict(head_branch='pr'),
                                 dict(conclusion='failure'), dict(path='untrusted'), dict(event='pull_request')]:
                    event.write_text(json.dumps({'workflow_run':run | override}))
                    with self.assertRaises(ValueError):
                        prepare.prepare()
                gh.assert_not_called()
                event.write_text(json.dumps({'workflow_run':run}))
                prepare.prepare()
                gh.assert_called_once()


if __name__ == '__main__':
    unittest.main()
