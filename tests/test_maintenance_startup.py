import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class MaintenanceStartupTests(unittest.TestCase):
    def test_game_modules_share_the_versioned_app_instance(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        entry = re.search(r'<script type="module" src="js/app\.js(\?[^"]+)">', html)
        self.assertIsNotNone(entry)
        version = entry.group(1)
        app = (ROOT / "js/app.js").read_text(encoding="utf-8")
        for game in ("wordsmith", "links", "crosswords", "atlas"):
            with self.subTest(game=game):
                self.assertIn(f'"./games/{game}.js{version}"', app)
                source = (ROOT / f"js/games/{game}.js").read_text(encoding="utf-8")
                self.assertIn(f'"../app.js{version}"', source)


if __name__ == "__main__":
    unittest.main()
