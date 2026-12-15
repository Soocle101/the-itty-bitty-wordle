const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

(async () => {
  const timers = new Map();
  let nextTimer = 0;
  const context = vm.createContext({
    console, setTimeout: (fn, delay) => { const id = ++nextTimer; timers.set(id, { fn, delay }); return id; },
    clearTimeout: id => timers.delete(id)
  });
  const saves = new vm.SourceTextModule(fs.readFileSync("js/player-saves.js", "utf8"), { context });
  const module = new vm.SourceTextModule(fs.readFileSync("js/automatic-backup.js", "utf8"), { context });
  await module.link(() => saves);
  await module.evaluate();
  const { playerSaveKey } = saves.namespace;
  const { createAutomaticBackup, isSignificantSaveChange } = module.namespace;
  assert.equal(isSignificantSaveChange("dc_save_v1:account:alice:dc_cw_mini_2026-12-15",
    '{"entries":{"0,0":"A"},"seconds":5}', '{"entries":{"0,0":"A"},"seconds":10}'), false);
  assert.equal(isSignificantSaveChange("dc_save_v1:account:alice:dc_cw_mini_2026-12-15",
    '{"entries":{},"seconds":5}', '{"entries":{"0,0":"A"},"seconds":5}'), true);
  const data = new Map();
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key)
  };
  const scope = "account:alice";
  const date = "2026-12-15";
  const key = playerSaveKey(scope, `dc_ws_${date}`);
  let cloud = null, writes = 0, online = true, status = "", restores = 0;
  let readHook = async () => {};
  const backup = createAutomaticBackup({
    storage,
    read: async () => { await readHook(); return cloud; },
    write: async (_uid, _date, local, revision) => {
      assert.equal(revision, cloud?.revision ?? null);
      cloud = { revision: `r${++writes}`, saves: { ...local } };
      return cloud.revision;
    },
    isOnline: () => online,
    onStatus: value => { status = value; },
    onRestore: () => { restores++; }
  });
  backup.select("alice", scope, date);
  await backup.flush();
  assert.equal(status, "empty");

  data.set(key, '{"current":"A"}');
  backup.changed();
  assert.equal([...timers.values()][0].delay, 30000);
  await backup.flush();
  assert.equal(cloud.saves[`dc_ws_${date}`], '{"current":"A"}');
  assert.equal(status, "saved");

  data.set(key, '{"current":"AB"}');
  backup.changed();
  await backup.flush();
  assert.equal(writes, 2);
  assert.equal(cloud.saves[`dc_ws_${date}`], '{"current":"AB"}');

  cloud = { revision: "other-device", saves: { [`dc_ws_${date}`]: '{"current":"XYZ"}' } };
  data.set(`dc_auto_backup_v1:${scope}:${date}`, JSON.stringify(cloud));
  data.set(key, '{"current":"ABC"}');
  backup.changed();
  await backup.flush();
  assert.equal(status, "conflict");
  assert.equal(writes, 2);
  assert.equal(data.get(key), '{"current":"ABC"}');

  data.delete(key);
  backup.retry();
  await backup.flush();
  assert.equal(data.get(key), '{"current":"XYZ"}');
  assert.equal(restores, 1);
  assert.equal(status, "saved");

  online = false;
  data.set(key, '{"current":"XYZQ"}');
  backup.changed();
  await backup.flush();
  assert.equal(status, "offline");
  assert.equal(writes, 2);
  online = true;
  backup.retry();
  await backup.flush();
  assert.equal(writes, 3);

  const markerKey = `dc_auto_backup_v1:${scope}:${date}`;
  const beforeRemoval = data.get(key);
  data.set(playerSaveKey(scope, `dc_links_${date}`), '{"order":[]}');
  backup.changed();
  await backup.flush();
  data.delete(playerSaveKey(scope, `dc_links_${date}`));
  data.set(key, '{"current":"CHANGED"}');
  await backup.flush();
  assert.equal(status, "conflict");
  assert.equal(cloud.saves[`dc_ws_${date}`], beforeRemoval);
  data.set(playerSaveKey(scope, `dc_links_${date}`), '{"order":[]}');
  data.set(key, beforeRemoval);
  await backup.flush();

  const oldCloud = cloud;
  data.delete(key);
  let finishRead;
  readHook = () => new Promise(resolve => { finishRead = resolve; });
  backup.select("alice", scope, date);
  const pending = backup.flush();
  await Promise.resolve();
  data.set(key, '{"current":"NEW"}');
  finishRead();
  await pending;
  assert.equal(status, "saved");
  assert.equal(data.get(key), '{"current":"NEW"}');
  assert.notEqual(cloud, oldCloud);

  cloud = { revision: "remote-race", saves: { [`dc_ws_${date}`]: '{"current":"REMOTE"}' } };
  data.delete(key);
  let release;
  readHook = () => new Promise(resolve => { release = resolve; });
  backup.select("alice", scope, date);
  const stale = backup.flush();
  await Promise.resolve();
  backup.select(null);
  release();
  await stale;
  assert.equal(data.has(key), false);
  assert.equal(restores, 1);
  assert.ok(data.has(markerKey));

  cloud = null;
  readHook = async () => {};
  const writesBeforePause = writes;
  backup.select("alice", scope, date, true);
  await backup.flush();
  assert.equal(status, "paused");
  backup.select("alice", scope, date);
  backup.retry();
  await backup.flush();
  assert.equal(writes, writesBeforePause);
  data.set(key, '{"current":"PLAY"}');
  backup.changed();
  await backup.flush();
  assert.equal(writes, writesBeforePause + 1);

  const remoteBefore = cloud;
  const bobScope = "account:bob";
  const bobKey = playerSaveKey(bobScope, `dc_ws_${date}`);
  let releaseBob;
  readHook = () => new Promise(resolve => { releaseBob = resolve; });
  backup.select("bob", bobScope, date);
  const bobPending = backup.flush();
  await Promise.resolve();
  data.set(bobKey, '{"current":"B"}');
  releaseBob();
  await bobPending;
  assert.equal(status, "conflict");
  assert.equal(data.get(bobKey), '{"current":"B"}');
  assert.equal(cloud, remoteBefore);
})().catch(error => { console.error(error); process.exitCode = 1; });
