import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class PlayerSaveTests(unittest.TestCase):
    def test_cloud_backup_conflicts_and_google_linking(self):
        result = subprocess.run(
            ["node", "--no-warnings", "--experimental-vm-modules", "tests/cloud_backup_test.cjs"],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_isolation_and_non_destructive_import(self):
        result = subprocess.run(
            ["node", "--no-warnings", "--experimental-vm-modules", "tests/player_saves_test.cjs"],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    unittest.main()
