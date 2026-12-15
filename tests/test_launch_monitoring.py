import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock
from urllib.error import HTTPError

from scripts.check_cloud_services import MAINTENANCE_URL, SDK_URL, check_services

ROOT = Path(__file__).resolve().parents[1]


class Response:
    def __init__(self, status=200):
        self.status = status

    def __enter__(self):
        return self

    def __exit__(self, *args):
        pass

    def read(self, size):
        return b"x"


class CloudServiceTests(unittest.TestCase):
    def test_sdk_and_firestore_are_checked(self):
        urls = []

        def open_url(url, timeout):
            urls.append(url)
            return Response()

        check_services(open_url)
        self.assertEqual(urls, [SDK_URL, MAINTENANCE_URL])

    def test_missing_maintenance_document_is_allowed_but_denial_is_not(self):
        def opener(code):
            def open_url(url, timeout):
                if url == MAINTENANCE_URL:
                    raise HTTPError(url, code, "error", {}, None)
                return Response()
            return open_url

        check_services(opener(404))
        with self.assertRaises(HTTPError):
            check_services(opener(403))

    def test_sdk_failure_is_not_ignored(self):
        with self.assertRaises(HTTPError):
            check_services(lambda url, timeout: (_ for _ in ()).throw(HTTPError(url, 503, "error", {}, None)))


class WorkflowFailureReportTests(unittest.TestCase):
    def run_report(self, existing="", fail_list=False):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            gh = path / "gh"
            log = path / "calls"
            gh.write_text(
                "#!/bin/sh\n"
                "printf '%s\\n' \"$*\" >> \"$CALL_LOG\"\n"
                "if [ \"$1 $2\" = 'issue list' ]; then\n"
                "  if [ \"$FAIL_LIST\" = 1 ]; then exit 1; fi\n"
                "  printf '%s' \"$EXISTING\"\n"
                "fi\n",
                encoding="utf-8",
            )
            gh.chmod(0o755)
            env = {
                **os.environ, "PATH": f"{path}:{os.environ['PATH']}", "CALL_LOG": str(log),
                "GH_TOKEN": "test", "GITHUB_REPOSITORY": "owner/repo", "GITHUB_RUN_ID": "123",
                "ISSUE_TITLE": "Published puzzle check failed", "EXISTING": existing,
                "FAIL_LIST": "1" if fail_list else "0",
            }
            result = subprocess.run(
                ["bash", "scripts/report_workflow_failure.sh"], cwd=ROOT, env=env,
                capture_output=True, text=True,
            )
            return result, log.read_text(encoding="utf-8")

    def test_creates_one_issue_for_a_new_failure(self):
        result, calls = self.run_report()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("issue create", calls)
        self.assertIn("/owner/repo/actions/runs/123", calls)

    def test_does_not_duplicate_an_open_issue(self):
        result, calls = self.run_report(existing="Published puzzle check failed\n")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn("issue create", calls)

    def test_list_failure_does_not_create_an_issue(self):
        result, calls = self.run_report(fail_list=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("issue create", calls)


if __name__ == "__main__":
    unittest.main()
