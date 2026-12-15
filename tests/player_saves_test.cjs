const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

(async () => {
  const module = new vm.SourceTextModule(fs.readFileSync("js/player-saves.js", "utf8"));
  await module.link(() => {});
  await module.evaluate();
  const { playerScope, playerSaveKey, importSaves, resultDates } = module.namespace;
  const data = new Map();
  const storage = {
    get length() { return data.size; },
    key(i) { return [...data.keys()][i]; },
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, value); }
  };
  const alice = playerScope({ uid: "alice", isAnonymous: false });
  const bob = playerScope({ uid: "bob", isAnonymous: false });
  const guest = playerScope({ uid: "guest-id", isAnonymous: true });
  const word = "dc_ws_2026-12-15";
  const result = "dc_results_2026-12-15";
  data.set(word, "legacy word");
  data.set(result, "legacy result");
  assert.equal(importSaves(storage, "legacy", alice), 1);
  assert.equal(data.get(playerSaveKey(alice, word)), "legacy word");
  assert.equal(data.get(word), "legacy word");
  assert.equal(data.get(playerSaveKey(bob, word)), undefined);
  data.set(playerSaveKey(bob, word), "bob progress");
  assert.equal(importSaves(storage, "legacy", bob), 0);
  assert.equal(data.get(playerSaveKey(bob, result)), undefined);
  data.set(playerSaveKey(guest, "dc_links_2026-12-14"), "guest");
  assert.equal(importSaves(storage, guest, alice), 1);
  assert.equal(data.get(playerSaveKey(alice, "dc_links_2026-12-14")), "guest");
  assert.deepEqual([...resultDates(storage, alice)], ["2026-12-15"]);
  assert.throws(() => importSaves(storage, alice, alice));
})();
