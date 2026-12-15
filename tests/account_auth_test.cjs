const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

(async () => {
  const source = fs.readFileSync("js/firebase.js", "utf8");
  let authCallback;
  let finishSignOut;
  let signOutCalls = 0;
  let emailCalls = 0;
  const auth = { currentUser: null, authStateReady: async () => {} };
  const mock = {
    initializeApp: () => ({}), getAuth: () => auth, getFirestore: () => ({}),
    GoogleAuthProvider: class { setCustomParameters() {} },
    onIdTokenChanged: (_auth, callback) => { authCallback = callback; return () => {}; },
    signOut: () => {
      signOutCalls++;
      return new Promise(resolve => {
        finishSignOut = () => { auth.currentUser = null; resolve(); };
      });
    },
    signInWithEmailAndPassword: async (_auth, email) => {
      emailCalls++;
      return { user: { uid: "account", email, isAnonymous: false } };
    }
  };
  const context = vm.createContext({ console, localStorage: { getItem: () => null } });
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
  const observed = [];
  module.namespace.subscribeAuthState(user => observed.push(user));
  auth.currentUser = { uid: "old-guest", isAnonymous: true };
  authCallback(auth.currentUser);
  assert.equal(observed[0], null);
  assert.equal(signOutCalls, 1);
  const login = module.namespace.signInEmail("user@example.test", "password");
  await Promise.resolve();
  assert.equal(emailCalls, 0);
  finishSignOut();
  assert.equal((await login).uid, "account");
  assert.equal(emailCalls, 1);
  const account = { uid: "account", isAnonymous: false, providerData: [{ providerId: "password" }] };
  auth.currentUser = account;
  authCallback(account);
  assert.equal(observed[1], account);
  auth.currentUser = { uid: "unsupported", isAnonymous: false, providerData: [{ providerId: "github.com" }] };
  authCallback(auth.currentUser);
  assert.equal(observed[2], null);
  assert.equal(signOutCalls, 2);
  finishSignOut();
  await Promise.resolve();
  auth.currentUser = null;
  await assert.rejects(module.namespace.syncScoreToLeaderboard("2026-12-15", { atlas: {} }), /Sign in/);
  assert.equal(signOutCalls, 2);
})().catch(error => { console.error(error); process.exitCode = 1; });
