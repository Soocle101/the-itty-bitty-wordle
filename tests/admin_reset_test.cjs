const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

(async () => {
  const source = fs.readFileSync("js/app.js", "utf8");
  const start = source.indexOf('document.getElementById("btn-admin-clear-today").addEventListener');
  const end = source.indexOf('\ndocument.getElementById("btn-admin-clear-cache")', start);
  assert.ok(start >= 0 && end > start);
  let handler;
  const status = { textContent: "" };
  const data = new Map([
    ["account:alice:dc_ws_2026-12-15", "old answer"],
    ["account:alice:dc_results_2026-12-15", "old result"],
    ["account:bob:dc_ws_2026-12-15", "other player"]
  ]);
  let cloud = { revision: "r1" }, fail = false, rendered = false, pause;
  const context = {
    document: { getElementById: id => id === "admin-clear-status" ? status : {
      addEventListener: (_name, callback) => { handler = callback; }
    } },
    isAdminSessionUnlocked: () => true, closeModalSafe() {}, adminModal: {},
    currentAuthUser: { uid: "alice" }, activeDate: "2026-12-15", saveScope: "account:alice",
    confirm: () => true, automaticBackup: { select() {}, waitForIdle: async () => {} },
    readProgressBackup: async () => cloud,
    resetProgressBackup: async (_uid, _date, revision) => {
      if (fail) throw new Error("offline");
      assert.equal(revision, cloud?.revision ?? null);
      cloud = null;
    },
    unmountPlayerGames: flush => assert.equal(flush, false),
    localStorage: { removeItem: key => data.delete(key) },
    playerSaveKey: (scope, key) => `${scope}:${key}`,
    setAutomaticBackupContext: value => { pause = value; },
    updateBadges() {}, mountTab: () => { rendered = true; }, activeTab: "wordsmith",
    renderAdminPanel() {}, showToast() {}, console: { error() {} }, setTimeout, clearTimeout
  };
  vm.runInNewContext(source.slice(start, end), context);
  const button = { disabled: false };
  fail = true;
  await handler({ currentTarget: button });
  assert.equal(data.get("account:alice:dc_ws_2026-12-15"), "old answer");
  assert.equal(cloud.revision, "r1");
  assert.match(status.textContent, /offline/);
  fail = false;
  await handler({ currentTarget: button });
  assert.equal(cloud, null);
  assert.equal(data.has("account:alice:dc_ws_2026-12-15"), false);
  assert.equal(data.has("account:alice:dc_results_2026-12-15"), false);
  assert.equal(data.get("account:bob:dc_ws_2026-12-15"), "other player");
  assert.equal(rendered, true);
  assert.equal(pause, true);
  assert.match(status.textContent, /Other devices and leaderboard entries are unchanged/);
})().catch(error => { console.error(error); process.exitCode = 1; });
