const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

(async () => {
  const source = fs.readFileSync("js/firebase.js", "utf8");
  const auth = { currentUser: { uid: "alice", isAnonymous: false } };
  const cache = new Map();
  let savedProfile = "Alice";
  let writes = 0;
  const mock = {
    initializeApp: () => ({}), getAuth: () => auth, getFirestore: () => ({}),
    GoogleAuthProvider: class { setCustomParameters() {} },
    doc: (...parts) => parts.slice(1).join("/"),
    getDoc: async () => ({ exists: () => true, data: () => ({ displayName: savedProfile }) }),
    updateProfile: async () => { writes++; }, setDoc: async () => { writes++; }
  };
  const context = vm.createContext({
    console, localStorage: { getItem: key => cache.get(key), setItem: (key, value) => cache.set(key, value) }
  });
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
  for (const name of ["FUCK", "f.u.c.k", "fuuuck", "sh1t", "N4ZI"]) {
    await assert.rejects(api.updateAccountDisplayName(name), { code: "display-name/inappropriate" });
    assert.equal(api.setPlayerName(name), "Anonymous");
  }
  assert.equal(writes, 0);
  for (const name of ["Alice", "Classic", "As", "Scunthorpe", "José", "花"]) {
    await api.updateAccountDisplayName(name);
    assert.equal(api.setPlayerName(name), name);
  }
  assert.equal(writes, 12);
  savedProfile = "sh1t";
  await assert.rejects(api.getAccountDisplayName(auth.currentUser), { code: "display-name/inappropriate" });
  cache.set("dc_player_name_v1", "sh1t");
  assert.equal(api.getPlayerName(), "Anonymous");
  savedProfile = "Alice";
  assert.equal(await api.getAccountDisplayName(auth.currentUser), "Alice");
})().catch(error => { console.error(error); process.exitCode = 1; });
