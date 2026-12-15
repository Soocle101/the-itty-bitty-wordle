import re
import subprocess
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class MaintenanceStartupTests(unittest.TestCase):
    def test_palette_selection_and_game_navigation(self):
        script = r"""
const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const source = fs.readFileSync("js/app.js", "utf8");
const start = source.indexOf("// Tab Navigation");
const end = source.indexOf("// Theme Toggle", start);
assert.ok(start >= 0 && end > start);
const makeElement = (dataset = {}, id = "") => ({
  dataset, id, attrs: {}, classes: new Set(), listeners: {},
  classList: { toggle(name, enabled) { enabled ? this.owner.classes.add(name) : this.owner.classes.delete(name); } },
  setAttribute(name, value) { this.attrs[name] = value; },
  addEventListener(name, callback) { this.listeners[name] = callback; }
});
const tabs = ["wordsmith", "links"].map(game => makeElement({ game }));
const views = ["wordsmith", "links"].map(game => makeElement({}, `view-${game}`));
const picker = makeElement(), palette = makeElement(), dock = makeElement();
for (const el of [...tabs, ...views]) el.classList.owner = el;
const body = { dataset: { palette: "ocean" } };
const values = {};
const mounted = [];
const context = {
  GAME_KEYS: ["wordsmith", "links"], activeTab: "wordsmith",
  document: {
    body,
    getElementById: id => ({ "game-picker": picker, "game-tabs": dock, "color-palette": palette })[id],
    querySelectorAll: selector => selector === ".tab" ? tabs : views
  },
  mountTab: game => mounted.push(game),
  localStorage: { setItem: (key, value) => { values[key] = value; } },
  showToast: () => {}, console
};
vm.runInNewContext(source.slice(start, end), context);
assert.equal(palette.value, "ocean");
palette.value = "sage";
palette.listeners.change();
assert.equal(body.dataset.palette, "sage");
assert.equal(values.dc_palette, "sage");
palette.value = "ladybug";
palette.listeners.change();
assert.equal(body.dataset.palette, undefined);
palette.value = "invalid";
palette.listeners.change();
assert.equal(values.dc_palette, "ladybug");
context.activateGame("links");
assert.equal(tabs[0].attrs["aria-pressed"], "false");
assert.equal(tabs[1].attrs["aria-pressed"], "true");
assert.ok(views[1].classes.has("active"));
assert.equal(picker.value, "links");
assert.deepEqual(mounted, ["links"]);
context.activateGame("invalid");
assert.deepEqual(mounted, ["links"]);
"""
        result = subprocess.run(
            ["node", "-e", script], cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_admin_session_requires_current_owner(self):
        script = r"""
const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const source = fs.readFileSync("js/app.js", "utf8");
const start = source.indexOf("function isAdminSessionUnlocked()");
const end = source.indexOf("\nfunction setAdminSessionUnlocked", start);
assert.ok(start >= 0 && end > start);
let owner = false;
let token = "expected";
const context = {
  isMaintenanceOwner: () => owner,
  sessionStorage: { getItem: () => token },
  ADMIN_SESSION_KEY: "session",
  ADMIN_PASSCODE_SHA256: "expected"
};
vm.runInNewContext(source.slice(start, end), context);
assert.equal(context.isAdminSessionUnlocked(), false);
owner = true;
assert.equal(context.isAdminSessionUnlocked(), true);
token = "incorrect";
assert.equal(context.isAdminSessionUnlocked(), false);
owner = false;
token = "expected";
assert.equal(context.isAdminSessionUnlocked(), false);
"""
        result = subprocess.run(
            ["node", "-e", script], cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_performance_preference_applies_before_app_module_loads(self):
        script = r"""
const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const html = fs.readFileSync("index.html", "utf8");
const match = html.match(/<body(?:\s[^>]*)?>\s*<script>([\s\S]*?)<\/script>/);
assert.ok(match, "Missing early performance preference script");
for (const [value, expected] of [["1", true], ["0", false], [null, false]]) {
  const classes = new Set();
  const body = { classList: { add: name => classes.add(name) }, dataset: {} };
  vm.runInNewContext(match[1], {
    localStorage: { getItem: key => key === "dc_palette" ? "ocean" : value },
    document: { body },
    console
  });
  assert.equal(classes.has("perf-mode"), expected);
  assert.equal(classes.has("dark"), expected);
  assert.equal(classes.has("colorblind"), expected);
  assert.equal(body.dataset.palette, "ocean");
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
