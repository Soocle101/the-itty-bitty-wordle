const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

(async () => {
  const source = fs.readFileSync("js/firebase.js", "utf8");
  const ownerUid = source.match(/const MAINTENANCE_OWNER_UID = "([^"]+)"/)[1];
  const auth = { currentUser: null, authStateReady: async () => {} };
  let observed;
  let written;
  let unsubscribed = false;
  const mock = {
    initializeApp: () => ({}), getAuth: () => auth, getFirestore: () => ({}),
    GoogleAuthProvider: class { setCustomParameters() {} },
    doc: () => "maintenance",
    getDoc: async () => ({ exists: () => true, data: () => ({ enabled: true, message: "Working" }) }),
    onSnapshot: (_ref, callback) => {
      callback({ exists: () => true, data: () => ({ enabled: true, message: "Working" }) });
      return () => { unsubscribed = true; };
    },
    setDoc: async (_ref, payload) => { written = payload; },
    serverTimestamp: () => "timestamp"
  };
  const context = vm.createContext({ console, localStorage: { getItem: () => null, setItem() {} } });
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
  assert.equal((await api.getMaintenanceStatus()).enabled, true);
  const unsubscribe = api.subscribeMaintenanceStatus(value => { observed = value; });
  assert.equal(observed.enabled, true);
  unsubscribe();
  assert.equal(unsubscribed, true);
  await assert.rejects(api.setMaintenanceMode(true, "Working"), { code: "owner-required" });
  auth.currentUser = { uid: ownerUid, isAnonymous: false, providerData: [{ providerId: "google.com" }] };
  await api.setMaintenanceMode(true, "Working");
  assert.equal(written.enabled, true);
  assert.equal(written.updatedBy, ownerUid);
  assert.equal(written.message, "Working");
})().catch(error => { console.error(error); process.exitCode = 1; });
