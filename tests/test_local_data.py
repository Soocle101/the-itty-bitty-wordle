import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class LocalDataTests(unittest.TestCase):
    def test_clears_only_game_data_and_preserves_maintenance_lock(self):
        script = """
const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
(async () => {
  const module = new vm.SourceTextModule(fs.readFileSync("js/local-data.js", "utf8"));
  await module.link(() => {});
  await module.evaluate();
  const data = new Map([
    ["dc_ws_2026-12-15", "puzzle"], ["dc_results_2026-12-15", "result"],
    ["dc_dark", "1"], ["dc_last_identity_v1", "account"], ["dc_save_v1:account:alice:dc_ws_2026-12-15", "puzzle"],
    ["dc_auto_backup_v1:account:alice:2026-12-15", "checkpoint"],
    ["dc_auto_backup_paused_v1:account:alice:2026-12-15", "1"],
    ["other_app_key", "keep"], ["dc_unrelated_app", "keep"],
    ["dc_local_maintenance", "keep"], ["dc_admin_lock_v1", "keep"]
  ]);
  const storage = {
    get length() { return data.size; },
    key(i) { return [...data.keys()][i]; },
    removeItem(key) { data.delete(key); }
  };
  module.namespace.clearLocalGameData(storage);
  assert.deepEqual([...data.keys()], ["other_app_key", "dc_unrelated_app", "dc_local_maintenance", "dc_admin_lock_v1"]);
  storage.removeItem = () => { throw new Error("storage denied"); };
  data.set("dc_dark", "1");
  assert.throws(() => module.namespace.clearLocalGameData(storage), /storage denied/);
})().catch(error => { console.error(error); process.exitCode = 1; });
"""
        result = subprocess.run(
            ["node", "--no-warnings", "--experimental-vm-modules", "-e", script],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    unittest.main()
