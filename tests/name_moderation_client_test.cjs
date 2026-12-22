const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

(async () => {
  const owner = "LOmSHmx5p7bj4vAA0fzedGX1O6C2";
  const auth = { currentUser: { uid: "alice", isAnonymous: false } };
  let profile = "Alice";
  let rejectName = false;
  const calls = [];
  const mock = {
    initializeApp: () => ({}), getAuth: () => auth, getFirestore: () => ({}),
    GoogleAuthProvider: class { setCustomParameters() {} },
    doc: (...parts) => parts.slice(1).join("/"),
    getDoc: async () => ({ exists: () => true, data: () => ({ displayName: profile }) })
  };
  const context = vm.createContext({ console, localStorage: { getItem: () => null } });
  const functions = new vm.SyntheticModule(["getFunctions", "httpsCallable"], function () {
    this.setExport("getFunctions", () => ({}));
    this.setExport("httpsCallable", (_functions, method) => async input => {
      calls.push({ method, input });
      if (rejectName) throw Object.assign(new Error("blocked"), { code: "functions/invalid-argument" });
      return { data: method === "approveDisplayName" ? { name: input.name } : { hidden: true } };
    });
  }, { context });
  await functions.link(() => {});
  await functions.evaluate();
  const source = fs.readFileSync("js/firebase.js", "utf8");
  const module = new vm.SourceTextModule(source, {
    context, importModuleDynamically: async () => functions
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
  assert.equal(await api.getAccountDisplayName(auth.currentUser), "Alice");
  assert.equal(calls.at(-1).method, "approveDisplayName");
  assert.equal(calls.at(-1).input.expectedUid, "alice");
  assert.equal(await api.updateAccountDisplayName(" Alice "), "Alice");
  rejectName = true;
  await assert.rejects(api.updateAccountDisplayName("Bad"), { code: "functions/invalid-argument" });
  rejectName = false;
  profile = "";
  await assert.rejects(api.getAccountDisplayName(auth.currentUser), { code: "functions/invalid-argument" });
  await assert.rejects(api.hideLeaderboardName("2026-12-21", "alice"), { code: "permission-denied" });
  auth.currentUser = { uid: owner, isAnonymous: false };
  await api.hideLeaderboardName("2026-12-21", "alice");
  assert.equal(calls.at(-1).method, "hideLeaderboardName");
  assert.equal(calls.at(-1).input.uid, "alice");
})().catch(error => { console.error(error); process.exitCode = 1; });
