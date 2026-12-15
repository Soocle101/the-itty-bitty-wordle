import subprocess
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class CrosswordInputTests(unittest.TestCase):
    def test_share_cards_preserve_real_guess_history(self):
        result = subprocess.run(
            ["node", "--no-warnings", "--experimental-vm-modules", "tests/share_cards_test.cjs"],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_keyboard_input_is_not_duplicated(self):
        result = subprocess.run(
            ["node", "--no-warnings", "--experimental-vm-modules", "tests/crossword_input_test.cjs"],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_wordsmith_remount_does_not_change_previous_edition(self):
        result = subprocess.run(
            ["node", "--no-warnings", "--experimental-vm-modules", "tests/wordsmith_remount_test.cjs"],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_dictionary_can_retry_after_network_failure(self):
        result = subprocess.run(
            ["node", "--no-warnings", "--experimental-vm-modules", "tests/dictionary_retry_test.cjs"],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    unittest.main()
