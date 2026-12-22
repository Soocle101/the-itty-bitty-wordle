const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

async function loadModule(filePath, linker) {
  const mod = new vm.SourceTextModule(fs.readFileSync(filePath, "utf8"), { identifier: filePath });
  await mod.link(linker || (() => {}));
  await mod.evaluate();
  return mod.namespace;
}

(async () => {
  const playerSaves = await loadModule("js/player-saves.js");
  const localData = await loadModule("js/local-data.js");
  const shareCards = await loadModule("js/share-cards.js");

  const appStub = new vm.SourceTextModule(`
    export function recordGameResult() {}
    export function getSavedResults() { return null; }
    export function showToast() {}
    export function shareResultText() {}
    export function saveGameState() { return true; }
    export function reportGameStorageError() {}
  `, { identifier: "app-stub" });
  const dictStub = new vm.SourceTextModule(`
    export async function loadWordsmithDictionary() { return []; }
  `, { identifier: "dict-stub" });
  const shareMod = new vm.SourceTextModule(fs.readFileSync("js/share-cards.js", "utf8"), { identifier: "share-cards" });

  const wordsmith = await loadModule("js/games/wordsmith.js", async specifier => {
    if (specifier.includes("app.js")) return appStub;
    if (specifier.includes("share-cards.js")) return shareMod;
    if (specifier.includes("wordsmith-dictionary.js")) return dictStub;
    throw new Error(`Unexpected import: ${specifier}`);
  });

  const atlas = await loadModule("js/games/atlas.js", async specifier => {
    if (specifier.includes("app.js")) return appStub;
    if (specifier.includes("share-cards.js")) return shareMod;
    throw new Error(`Unexpected import: ${specifier}`);
  });

  // 1. Storage isolation (dc_evil_* vs dc_*)
  const data = new Map();
  const storage = {
    get length() { return data.size; },
    key(i) { return [...data.keys()][i]; },
    getItem(k) { return data.has(k) ? data.get(k) : null; },
    setItem(k, v) { data.set(k, v); },
    removeItem(k) { data.delete(k); }
  };
  const alice = playerSaves.playerScope({ uid: "alice", isAnonymous: false });
  const normalResKey = playerSaves.playerSaveKey(alice, "dc_results_2026-12-22");
  const evilResKey = playerSaves.playerSaveKey(alice, "dc_evil_results_2026-12-22");
  assert.notEqual(normalResKey, evilResKey);
  data.set(normalResKey, JSON.stringify({ wordsmith: { solved: true } }));
  data.set(evilResKey, JSON.stringify({ wordsmith: { solved: false } }));
  assert.deepEqual(playerSaves.resultDates(storage, alice, "normal"), ["2026-12-22"]);
  assert.deepEqual(playerSaves.resultDates(storage, alice, "evil"), ["2026-12-22"]);
  assert.equal(Object.keys(playerSaves.readEditionSaves(storage, alice, "2026-12-22", "normal")).length, 1);
  assert.equal(Object.keys(playerSaves.readEditionSaves(storage, alice, "2026-12-22", "evil")).length, 1);

  data.set("dc_evil_mercy", "1");
  data.set("dc_evil_streak_debt_v1:account:alice", JSON.stringify({ debt: 2 }));
  localData.clearLocalGameData(storage);
  assert.equal(data.size, 0);

  // 2. Absurdle bucketing & deterministic lie
  const bucket = wordsmith.bucketAbsurdleCandidates("CRANE", ["CRANE", "SLATE", "STARE", "TRACE"]);
  assert.ok(bucket.words.length >= 1);
  const lie1 = wordsmith.computeAbsurdleLie(["absent", "absent", "absent", "absent", "absent"], "2026-12-22", "sess-1", 0);
  const lie2 = wordsmith.computeAbsurdleLie(["absent", "absent", "absent", "absent", "absent"], "2026-12-22", "sess-1", 0);
  assert.deepEqual(lie1, lie2);
  assert.notEqual(lie1.pattern[lie1.lieIdx], "absent");

  // 3. Atlas bearing inversion
  assert.equal(atlas.invertBearing("N"), "S");
  assert.equal(atlas.invertBearing("NE"), "SW");
  assert.equal(atlas.invertBearing("W"), "E");

  // 4. Share cards: 6/6 SWEEP, partial, DNF & GASLIT
  const sweepCard = shareCards.formatEvilFullDayCard("2026-12-22", {
    wordsmith: { solved: true, guesses: 4 },
    links: { solved: true, mistakes: 1 },
    mini: { solved: true, seconds: 45 },
    midi: { solved: true, seconds: 120 },
    daily: { solved: true, seconds: 300 },
    atlas: { solved: true, guesses: 3 }
  }, 1.5, { mercyMode: false, streakDebt: 0 });
  assert.match(sweepCard, /6\/6 SWEEP/);
  assert.match(sweepCard, /×1\.50/);
  assert.match(sweepCard, /1874 pts/);

  const gaslitCard = shareCards.formatEvilFullDayCard("2026-12-22", {
    wordsmith: { solved: false, guesses: 6, gaslit: true },
    links: { solved: true, mistakes: 2, gaslit: true }
  }, 1.25, { mercyMode: true, streakDebt: 3 });
  assert.match(gaslitCard, /DNF · GASLIT/);
  assert.match(gaslitCard, /Mercy/);
  assert.match(gaslitCard, /Debt: 3/);
  assert.match(gaslitCard, /Status: GASLIT/);
})();
