const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");

(async () => {
  const auth = { currentUser: { uid: "alice", isAnonymous: false }, authStateReady: async () => {} };
  let cloud = null;
  let linkedUser = null;
  const mock = {
    initializeApp: () => ({}), getAuth: () => auth, getFirestore: () => ({}),
    GoogleAuthProvider: class { setCustomParameters() {} },
    EmailAuthProvider: class { static credential(email, password) { return { email, password }; } },
    doc: (...parts) => parts.slice(1).join("/"),
    serverTimestamp: () => "timestamp",
    getDocFromServer: async ref => {
      assert.equal(ref, "players/alice/progress/2026-12-15");
      return { exists: () => cloud !== null, data: () => cloud };
    },
    runTransaction: async (db, callback) => callback({
      get: async () => ({ exists: () => cloud !== null, data: () => cloud }),
      set: (ref, value) => { cloud = value; },
      delete: () => { cloud = null; }
    }),
    linkWithPopup: async user => { linkedUser = user; return { user }; },
    signInWithEmailAndPassword: async (instance, email) => ({ user: { uid: email } }),
    linkWithCredential: async () => { throw Object.assign(new Error("exists"), { code: "auth/email-already-in-use" }); }
  };
  const source = fs.readFileSync("js/firebase.js", "utf8");
  const context = vm.createContext({ crypto: webcrypto, console });
  const module = new vm.SourceTextModule(source, { context });
  await module.link(specifier => {
    const match = [...source.matchAll(/import\s*\{([^}]+)\}\s*from\s*"([^"]+)"/gs)]
      .find(entry => entry[2] === specifier);
    const names = match[1].split(",").map(name => name.trim()).filter(Boolean);
    return new vm.SyntheticModule(names, function () {
      for (const name of names) this.setExport(name, mock[name] || (() => {}));
    }, { context });
  });
  await module.evaluate();
  const api = module.namespace;
  assert.equal(await api.readProgressBackup("alice", "2026-12-15"), null);
  await api.writeProgressBackup("alice", "2026-12-15", { test: "{}" }, null);
  const original = cloud.revision;
  assert.equal((await api.readProgressBackup("alice", "2026-12-15")).revision, original);
  await assert.rejects(api.writeProgressBackup("alice", "2026-12-15", {}, null), /changed/);
  await assert.rejects(api.deleteProgressBackup("alice", "2026-12-15", "stale"), /changed/);
  assert.equal(cloud.revision, original);
  await api.deleteProgressBackup("alice", "2026-12-15", original);
  assert.equal(cloud, null);
  await api.linkGoogleAccount();
  assert.equal(linkedUser.uid, "alice");
  auth.currentUser = { uid: "guest", isAnonymous: true };
  await assert.rejects(api.readProgressBackup("alice", "2026-12-15"), /Sign in/);
  await assert.rejects(api.linkGoogleAccount(), /Sign in/);
  assert.equal((await api.signInEmail(" old@example.test ", "password")).uid, "old@example.test");
})().catch(error => { console.error(error); process.exitCode = 1; });
