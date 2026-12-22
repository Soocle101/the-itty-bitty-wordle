const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

(async () => {
  const auth = { currentUser: { uid: "alice", isAnonymous: false, providerData: [{ providerId: "password" }] }, authStateReady: async () => {} };
  const cache = new Map();
  global.localStorage = {
    getItem: key => cache.get(key) || null,
    setItem: (key, value) => cache.set(key, value)
  };
  let cloud = {
    id: "alice", uid: "alice", name: "Alice", multiplier: 1,
    wordsmith: { solved: true, guesses: 2 }
  };
  let fail = false;
  const mock = {
    initializeApp: () => ({}), getAuth: () => auth, getFirestore: () => ({}),
    GoogleAuthProvider: class { setCustomParameters() {} },
    doc: (...parts) => parts.slice(1).join("/"),
    collection: (...parts) => parts.slice(1).join("/"),
    serverTimestamp: () => "timestamp",
    runTransaction: async (db, callback) => {
      if (fail) throw new Error("offline");
      return callback({
        get: async () => ({ exists: () => !!cloud, data: () => cloud }),
        set: (ref, value) => { cloud = value; }
      });
    },
    getDocsFromServer: async () => {
      if (fail) throw new Error("offline");
      return { forEach: callback => cloud && callback({ id: "alice", data: () => cloud }) };
    }
  };
  const source = fs.readFileSync("js/firebase.js", "utf8");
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
  const api = module.namespace;
  assert.equal(await api.syncScoreToLeaderboard("2026-12-15", {
    wordsmith: { solved: false, guesses: 6 }, links: { solved: true, mistakes: 1 }
  }), true);
  assert.equal(cloud.wordsmith.guesses, 2);
  assert.equal(cloud.links.mistakes, 1);
  assert.equal(await api.syncScoreToLeaderboard("2026-12-15", {
    wordsmith: { solved: true, guesses: 3, share: "🟩🟩🟩🟩🟩" }
  }), true);
  assert.equal(cloud.wordsmith.share, undefined);
  assert.equal(await api.syncScoreToLeaderboard("2026-12-15", {
    wordsmith: { solved: true, guesses: 2, share: "⬛⬛⬛⬛⬛\n🟩🟩🟩🟩🟩" }
  }), true);
  assert.equal(cloud.wordsmith.guesses, 2);
  assert.equal(cloud.wordsmith.share, "⬛⬛⬛⬛⬛\n🟩🟩🟩🟩🟩");
  assert.equal(cloud.links.mistakes, 1);
  const online = await api.fetchLeaderboard("2026-12-15");
  assert.equal(online.cloudAvailable, true);
  assert.equal(online.rows[0].localOnly, false);
  cloud.name = "sh1t";
  assert.equal((await api.fetchLeaderboard("2026-12-15")).rows[0].name, "Anonymous");
  fail = true;
  assert.equal(await api.syncScoreToLeaderboard("2026-12-15", {
    atlas: { solved: true, guesses: 2 }
  }), false);
  const offline = await api.fetchLeaderboard("2026-12-15");
  assert.equal(offline.cloudAvailable, false);
  assert.equal(offline.rows[0].localOnly, true);
})().catch(error => { console.error(error); process.exitCode = 1; });
