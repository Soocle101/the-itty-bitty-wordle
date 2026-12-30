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
  let cloudRows = null;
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
      return { forEach: callback => (cloudRows || (cloud ? [{ id: "alice", data: cloud }] : []))
        .forEach(row => callback({ id: row.id, data: () => row.data })) };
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
  cache.set("dc_lb_cache_2026-12-15", JSON.stringify({
    legacy: { uid: "alice", name: "Alice", totalScore: 10 },
    bob: { id: "bob", uid: "bob", name: "Alice", totalScore: 20 },
    carol: { name: "Carol", totalScore: 30 }
  }));
  cloudRows = [
    { id: "alice", data: { uid: "alice", name: "Alice", totalScore: 40 } },
    { id: "old-alice", data: { uid: "alice", name: "Alice", totalScore: 10 } },
    { id: "dave", data: { uid: "dave", name: "Alice", totalScore: 50 } }
  ];
  for (const rows of [cloudRows, [...cloudRows].reverse()]) {
    cloudRows = rows;
    const result = await api.fetchLeaderboard("2026-12-15");
    assert.equal(result.rows.length, 4);
    assert.equal(result.rows.find(row => row.uid === "alice").id, "alice");
    assert.equal(result.rows.find(row => row.id === "carol").localOnly, true);
    assert.equal(result.rows.filter(row => row.name === "Alice").length, 3);
  }
  cache.set("dc_evil_lb_cache_2026-12-15", JSON.stringify({
    evil: { uid: "alice", name: "Alice", totalScore: 5 }
  }));
  assert.equal((await api.fetchLeaderboard("2026-12-15", "evil")).rows.length, 2);
  fail = true;
  assert.equal(await api.syncScoreToLeaderboard("2026-12-15", {
    atlas: { solved: true, guesses: 2 }
  }), false);
  const offline = await api.fetchLeaderboard("2026-12-15");
  assert.equal(offline.cloudAvailable, false);
  assert.equal(offline.rows[0].localOnly, true);
})().catch(error => { console.error(error); process.exitCode = 1; });
