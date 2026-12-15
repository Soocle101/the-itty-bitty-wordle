import subprocess
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class LeaderboardAdminTests(unittest.TestCase):
    def test_sync_preserves_cloud_results_and_identifies_local_fallback(self):
        result = subprocess.run(
            ["node", "--no-warnings", "--experimental-vm-modules", "tests/leaderboard_sync_test.cjs"],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_owner_clear_batches_and_failures(self):
        script = r"""
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync("js/firebase.js", "utf8");
const auth = { currentUser: { uid: "LOmSHmx5p7bj4vAA0fzedGX1O6C2", isAnonymous: false } };
const cache = new Map([["dc_lb_cache_2026-12-15", "cached"]]);
global.localStorage = {
  getItem: key => cache.get(key) || null,
  setItem: (key, value) => cache.set(key, value),
  removeItem: key => cache.delete(key)
};
let documents = Array.from({length: 405}, (_, id) => ({ ref: id }));
let commits = 0;
let offline = false;
let failCommit = false;
const mock = {
  initializeApp: () => ({}), getAuth: () => auth, getFirestore: () => ({}),
  isSupported: async () => false,
  GoogleAuthProvider: class { setCustomParameters() {} },
  doc: (...parts) => parts.slice(1).join("/"),
  deleteDoc: async path => {
    if (path !== "dailyLeaderboard/2026-12-15/entries/alice") throw new Error("Incorrect entry path");
    documents = documents.filter(doc => doc.id !== "alice");
  },
  getDocFromServer: async path => {
    if (path !== "config/maintenance") throw new Error("Incorrect connectivity path");
  },
  collection: (...parts) => parts.slice(1).join("/"),
  query: (collection, maximum) => ({ collection, maximum }),
  limit: value => value,
  getDocsFromServer: async request => {
    if (offline) throw new Error("offline");
    const collection = typeof request === "string" ? request : request.collection;
    const maximum = typeof request === "string" ? Infinity : request.maximum;
    if (collection !== "dailyLeaderboard/2026-12-15/entries" || (maximum !== 400 && maximum !== Infinity))
      throw new Error("Incorrect deletion scope");
    const docs = documents.slice(0, maximum);
    return { empty: docs.length === 0, size: docs.length, forEach: fn => docs.forEach(fn) };
  },
  writeBatch: () => {
    const removed = new Set();
    return {
      delete: ref => removed.add(ref),
      commit: async () => {
        if (failCommit && commits === 1) throw new Error("commit failed");
        documents = documents.filter(doc => !removed.has(doc.ref)); commits++;
      }
    };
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
  const clear = module.namespace.clearLeaderboardEntries;
  auth.currentUser = { uid: "other", isAnonymous: false };
  await clear("2026-12-15").then(() => { throw new Error("Non-owner was allowed"); },
    error => { if (error.code !== "permission-denied") throw error; });
  auth.currentUser = { uid: "LOmSHmx5p7bj4vAA0fzedGX1O6C2", isAnonymous: false };
  await clear("bad/date").then(() => { throw new Error("Invalid date was allowed"); }, () => {});
  offline = true;
  await clear("2026-12-15").then(() => { throw new Error("Offline clear succeeded"); }, () => {});
  if (!cache.has("dc_lb_cache_2026-12-15")) throw new Error("Cache cleared on failure");
  offline = false;
  failCommit = true;
  await clear("2026-12-15").then(() => { throw new Error("Failed commit succeeded"); }, () => {});
  if (documents.length !== 5 || !cache.has("dc_lb_cache_2026-12-15")) throw new Error("Partial failure handled incorrectly");
  failCommit = false;
  if (await clear("2026-12-15") !== 5 || commits !== 2 || documents.length) throw new Error("Retry deletion failed");
  if (cache.has("dc_lb_cache_2026-12-15")) throw new Error("Cache not cleared");
  documents = [
    { id: "alice", ref: "alice", data: () => ({ name: "Alice", totalScore: 10 }) },
    { id: "bob", ref: "bob", data: () => ({ name: "Bob", totalScore: 20 }) }
  ];
  cache.set("dc_lb_cache_2026-12-15", JSON.stringify({ alice: {}, bob: {} }));
  const entries = await module.namespace.listLeaderboardEntries("2026-12-15");
  if (entries.length !== 2 || entries[0].id !== "alice") throw new Error("List entries failed");
  await module.namespace.deleteLeaderboardEntry("2026-12-15", "alice");
  if (documents.length !== 1 || documents[0].id !== "bob") throw new Error("Individual delete failed");
  const cached = JSON.parse(cache.get("dc_lb_cache_2026-12-15"));
  if (cached.alice || !cached.bob) throw new Error("Individual cache cleanup failed");
  await module.namespace.checkCloudConnection();
})().catch(error => { console.error(error); process.exitCode = 1; });
"""
        result = subprocess.run(
            ["node", "--no-warnings", "--experimental-vm-modules", "-e", script],
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    unittest.main()
