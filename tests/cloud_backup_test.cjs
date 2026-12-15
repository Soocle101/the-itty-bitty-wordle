const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");

(async () => {
  const auth = { currentUser: { uid: "alice", isAnonymous: false, providerData: [{ providerId: "password" }] }, authStateReady: async () => {} };
  let cloud = null;
  let linkedUser = null;
  const deletionCalls = [];
  const mock = {
    initializeApp: () => ({}), getAuth: () => auth, getFirestore: () => ({}),
    GoogleAuthProvider: class { setCustomParameters() {} },
    EmailAuthProvider: class { static credential(email, password) { return { email, password }; } },
    doc: (...parts) => parts.slice(1).join("/"),
    serverTimestamp: () => "timestamp",
    getDocFromServer: async ref => {
      if (ref === "config/accountDeletion") return { exists: () => true, data: () => ({ enabled: true }) };
      assert.equal(ref, "players/alice/progress/2026-12-15");
      return { exists: () => cloud !== null, data: () => cloud };
    },
    runTransaction: async (db, callback) => callback({
      get: async () => ({ exists: () => cloud !== null, data: () => cloud }),
      set: (ref, value) => { cloud = value; },
      delete: () => { cloud = null; }
    }),
    linkWithPopup: async user => { linkedUser = user; return { user }; },
    reauthenticateWithCredential: async (user, credential) => deletionCalls.push(["password", user.uid, credential.email]),
    reauthenticateWithPopup: async user => deletionCalls.push(["google", user.uid]),
    getFunctions: () => ({}),
    httpsCallable: (instance, name, options) => {
      assert.equal(name, "deleteAccount");
      assert.equal(options.timeout, 570000);
      return async data => {
        assert.equal(data.expectedUid, "alice");
        deletionCalls.push(["delete"]);
        return { data: { deleted: true } };
      };
    },
    signOut: async () => { auth.currentUser = null; },
    signInWithEmailAndPassword: async (instance, email) => ({ user: { uid: email } }),
    linkWithCredential: async () => { throw Object.assign(new Error("exists"), { code: "auth/email-already-in-use" }); }
  };
  const source = fs.readFileSync("js/firebase.js", "utf8");
  const context = vm.createContext({ crypto: webcrypto, console });
  let functionsImports = 0;
  let onFunctionsImport = () => {};
  const module = new vm.SourceTextModule(source, {
    context,
    importModuleDynamically: async specifier => {
      assert.match(specifier, /firebase-functions\.js$/);
      functionsImports++;
      onFunctionsImport();
      const functions = new vm.SyntheticModule(["getFunctions", "httpsCallable"], function () {
        this.setExport("getFunctions", mock.getFunctions);
        this.setExport("httpsCallable", mock.httpsCallable);
      }, { context });
      await functions.link(() => {});
      await functions.evaluate();
      return functions;
    }
  });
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
  assert.equal(functionsImports, 0);
  assert.equal(await api.readProgressBackup("alice", "2026-12-15"), null);
  await api.writeProgressBackup("alice", "2026-12-15", { test: "{}" }, null);
  const original = cloud.revision;
  assert.equal((await api.readProgressBackup("alice", "2026-12-15")).revision, original);
  await assert.rejects(api.writeProgressBackup("alice", "2026-12-15", {}, null), /changed/);
  await assert.rejects(api.deleteProgressBackup("alice", "2026-12-15", "stale"), /changed/);
  assert.equal(cloud.revision, original);
  await assert.rejects(api.resetProgressBackup("alice", "2026-12-15", null), /changed/);
  assert.equal(cloud.revision, original);
  await api.resetProgressBackup("alice", "2026-12-15", original);
  assert.equal(cloud, null);
  await api.resetProgressBackup("alice", "2026-12-15", null);
  await assert.rejects(api.resetProgressBackup("other", "2026-12-15", null), /same account/);
  await api.writeProgressBackup("alice", "2026-12-15", { test: "{}" }, null);
  await api.deleteProgressBackup("alice", "2026-12-15", cloud.revision);
  await api.linkGoogleAccount();
  assert.equal(linkedUser.uid, "alice");
  auth.currentUser = { uid: "alice", email: "alice@example.test", isAnonymous: false, providerData: [{ providerId: "password" }],
    getIdToken: async force => { assert.equal(force, true); deletionCalls.push(["refresh"]); } };
  assert.equal(await api.getAccountDeletionStatus(), true);
  await api.deleteOwnAccount("password", "password", "alice");
  assert.equal(functionsImports, 1);
  assert.deepEqual(deletionCalls, [["password", "alice", "alice@example.test"], ["refresh"], ["delete"]]);
  deletionCalls.length = 0;
  await api.deleteOwnAccount("google", "", "alice");
  assert.deepEqual(deletionCalls, [["google", "alice"], ["refresh"], ["delete"]]);
  const alice = auth.currentUser;
  onFunctionsImport = () => { auth.currentUser = { uid: "other", isAnonymous: false }; };
  await assert.rejects(api.deleteOwnAccount("google", "", "alice"), /account changed/);
  auth.currentUser = alice;
  onFunctionsImport = () => {};
  await assert.rejects(api.deleteOwnAccount("password", "", "alice"), /password/);
  await assert.rejects(api.deleteOwnAccount("google", "", "other"), /same account/);
  await api.signOutDeletedAccount("other");
  assert.equal(auth.currentUser.uid, "alice");
  await api.signOutDeletedAccount("alice");
  assert.equal(auth.currentUser, null);
  auth.currentUser = { uid: "guest", isAnonymous: true };
  await assert.rejects(api.readProgressBackup("alice", "2026-12-15"), /Sign in/);
  await assert.rejects(api.linkGoogleAccount(), /Sign in/);
  assert.equal((await api.signInEmail(" old@example.test ", "password")).uid, "old@example.test");
})().catch(error => { console.error(error); process.exitCode = 1; });
