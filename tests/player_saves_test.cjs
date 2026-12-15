const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

(async () => {
  const module = new vm.SourceTextModule(fs.readFileSync("js/player-saves.js", "utf8"));
  await module.link(() => {});
  await module.evaluate();
  const { playerScope, playerSaveKey, clearPlayerScope, importSaves, resultDates,
    readEditionSaves, validateEditionSaves, restoreEditionSaves } = module.namespace;
  const data = new Map();
  const storage = {
    get length() { return data.size; },
    key(i) { return [...data.keys()][i]; },
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, value); },
    removeItem(key) { data.delete(key); }
  };
  const alice = playerScope({ uid: "alice", isAnonymous: false });
  const bob = playerScope({ uid: "bob", isAnonymous: false });
  const guest = playerScope({ uid: "guest-id", isAnonymous: true });
  const word = "dc_ws_2026-12-15";
  const result = "dc_results_2026-12-15";
  data.set(word, "legacy word");
  data.set(result, JSON.stringify({ wordsmith: { solved: true }, links: { solved: true } }));
  data.set("dc_links_2026-12-15", "legacy links");
  assert.equal(importSaves(storage, "legacy", alice), 1);
  assert.equal(data.get(playerSaveKey(alice, word)), "legacy word");
  assert.equal(data.get(word), "legacy word");
  assert.equal(data.get(playerSaveKey(bob, word)), undefined);
  data.set(playerSaveKey(bob, word), "bob progress");
  assert.equal(importSaves(storage, "legacy", bob), 1);
  assert.equal(data.get(playerSaveKey(bob, word)), "bob progress");
  assert.equal(data.get(playerSaveKey(bob, "dc_links_2026-12-15")), "legacy links");
  assert.deepEqual(JSON.parse(data.get(playerSaveKey(bob, result))), { links: { solved: true } });
  assert.equal(importSaves(storage, "legacy", bob), 0);
  data.set("dc_ws_2026-12-13", "older word");
  data.set("dc_results_2026-12-13", JSON.stringify({ wordsmith: { solved: true }, mini: { solved: true } }));
  data.set(playerSaveKey(bob, "dc_results_2026-12-13"), JSON.stringify({ wordsmith: { solved: false } }));
  assert.equal(importSaves(storage, "legacy", bob), 1);
  assert.equal(data.get(playerSaveKey(bob, "dc_ws_2026-12-13")), undefined);
  assert.deepEqual(JSON.parse(data.get(playerSaveKey(bob, "dc_results_2026-12-13"))), {
    wordsmith: { solved: false }, mini: { solved: true }
  });
  data.set(playerSaveKey(guest, "dc_links_2026-12-14"), "guest");
  assert.equal(importSaves(storage, guest, alice), 1);
  assert.equal(data.get(playerSaveKey(alice, "dc_links_2026-12-14")), "guest");
  assert.deepEqual([...resultDates(storage, alice)], ["2026-12-15"]);
  assert.throws(() => importSaves(storage, alice, alice));
  const payload = { "dc_ws_2026-12-16": '{"guesses":["HELLO"]}', "dc_results_2026-12-16": "{}" };
  validateEditionSaves(payload, "2026-12-16");
  restoreEditionSaves(storage, alice, "2026-12-16", payload);
  assert.equal(readEditionSaves(storage, alice, "2026-12-16")["dc_ws_2026-12-16"], payload["dc_ws_2026-12-16"]);
  assert.throws(() => restoreEditionSaves(storage, alice, "2026-12-16", payload), /already has/);
  assert.throws(() => validateEditionSaves({ bad: "{}" }, "2026-12-16"), /Invalid backup/);
  assert.throws(() => validateEditionSaves({ "dc_ws_2026-12-16": "null" }, "2026-12-16"), /Invalid puzzle/);
  assert.throws(() => validateEditionSaves(payload, "2026-02-31"), /Invalid edition/);
  let writes = 0;
  const failingStorage = {
    ...storage,
    getItem: () => null,
    setItem(key, value) {
      if (++writes === 2) throw new Error("quota");
      data.set(key, value);
    }
  };
  assert.throws(() => restoreEditionSaves(failingStorage, bob, "2026-12-16", payload), /quota/);
  assert.equal(data.has(playerSaveKey(bob, "dc_ws_2026-12-16")), false);

  const importData = new Map([
    ["dc_ws_2026-12-20", '{"current":"A"}'],
    ["dc_results_2026-12-20", '{"wordsmith":{"solved":true}}']
  ]);
  let importWrites = 0;
  const interruptedImport = {
    get length() { return importData.size; },
    key(i) { return [...importData.keys()][i]; },
    getItem: key => importData.get(key) ?? null,
    setItem(key, value) {
      if (++importWrites === 2) throw new Error("quota");
      importData.set(key, value);
    },
    removeItem: key => importData.delete(key)
  };
  assert.throws(() => importSaves(interruptedImport, "legacy", bob), /quota/);
  assert.equal(importData.has(playerSaveKey(bob, "dc_ws_2026-12-20")), false);
  assert.equal(importData.get("dc_ws_2026-12-20"), '{"current":"A"}');

  const cacheKey = "dc_lb_cache_2026-12-15";
  data.set(cacheKey, JSON.stringify({ alice: { name: "Alice" }, bob: { name: "Bob" } }));
  data.set(`dc_auto_backup_v1:${alice}:2026-12-15`, "alice checkpoint");
  data.set(`dc_auto_backup_v1:${bob}:2026-12-15`, "bob checkpoint");
  clearPlayerScope(storage, alice, "alice");
  assert.equal(data.has(playerSaveKey(alice, word)), false);
  assert.equal(data.has(`dc_auto_backup_v1:${alice}:2026-12-15`), false);
  assert.equal(data.get(`dc_auto_backup_v1:${bob}:2026-12-15`), "bob checkpoint");
  assert.equal(data.get(playerSaveKey(bob, word)), "bob progress");
  assert.equal(data.get(playerSaveKey(guest, "dc_links_2026-12-14")), "guest");
  assert.deepEqual(JSON.parse(data.get(cacheKey)), { bob: { name: "Bob" } });
})();
