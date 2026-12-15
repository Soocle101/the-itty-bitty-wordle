import re
import subprocess
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class MaintenanceStartupTests(unittest.TestCase):
    def test_performance_preference_applies_before_app_module_loads(self):
        script = r"""
const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const html = fs.readFileSync("index.html", "utf8");
const match = html.match(/<body>\s*<script>([\s\S]*?)<\/script>/);
assert.ok(match, "Missing early performance preference script");
for (const [value, expected] of [["1", true], ["0", false], [null, false]]) {
  const classes = new Set();
  vm.runInNewContext(match[1], {
    localStorage: { getItem: () => value },
    document: { body: { classList: { add: name => classes.add(name) } } },
    console
  });
  assert.equal(classes.has("perf-mode"), expected);
}
"""
        result = subprocess.run(
            ["node", "-e", script], cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_firebase_module_initializes_and_subscribes(self):
        script = r"""
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync("js/firebase.js", "utf8");
const auth = { currentUser: null };
let subscribed = false;
const mock = {
  initializeApp: () => ({}),
  getAuth: () => auth,
  getFirestore: () => ({}),
  isSupported: async () => false,
  GoogleAuthProvider: class { setCustomParameters() {} },
  onIdTokenChanged: (instance, callback) => {
    if (instance !== auth) throw new Error("Incorrect auth instance");
    subscribed = true;
    callback(null);
    return () => {};
  }
};
(async () => {
  const module = new vm.SourceTextModule(source);
  await module.link(specifier => {
    const match = [...source.matchAll(/import\s*\{([^}]+)\}\s*from\s*"([^"]+)"/gs)]
      .find(entry => entry[2] === specifier);
    const names = match[1].split(",").map(name => name.trim()).filter(Boolean);
    return new vm.SyntheticModule(names, function () {
      for (const name of names) this.setExport(name, mock[name] || (() => {}));
    });
  });
  await module.evaluate();
  let observed = false;
  module.namespace.subscribeAuthState(user => { observed = user === null; });
  if (!subscribed || !observed) throw new Error("Auth state subscription failed");
})().catch(error => { console.error(error); process.exitCode = 1; });
"""
        result = subprocess.run(
            ["node", "--no-warnings", "--experimental-vm-modules", "-e", script],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)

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
