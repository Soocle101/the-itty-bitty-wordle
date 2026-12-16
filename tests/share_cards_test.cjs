const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

class Element extends EventTarget {
  constructor() {
    super();
    this.classList = { add() {}, remove() {} };
    this.children = [];
    this.textContent = "";
    this.nodes = new Map();
  }
  set innerHTML(value) { this.html = value; this.children = []; this.nodes.clear(); }
  querySelector(selector) {
    if (!this.nodes.has(selector)) this.nodes.set(selector, new Element());
    return this.nodes.get(selector);
  }
  appendChild(child) { this.children.push(child); }
  append(...children) { this.children.push(...children); }
  setAttribute() {}
  replaceChildren(...children) { this.children = children; }
}

(async () => {
  const data = new Map();
  const localStorage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value)
  };
  const document = {
    createElement: () => new Element(),
    createElementNS: () => new Element(),
    createDocumentFragment: () => new Element()
  };
  const window = new EventTarget();
  const fetch = async () => ({ ok: true, json: async () => ({ countries: [] }) });
  const context = vm.createContext({ document, window, localStorage, AbortController, fetch, console });
  const cards = new vm.SourceTextModule(fs.readFileSync("js/share-cards.js", "utf8"), { context });
  await cards.link(() => {});
  await cards.evaluate();
  const { cleanShareGrid, linksGuessRow, atlasGuessGrid, formatAtlasShareGrid, formatGameScorecards } = cards.namespace;
  assert.equal(cleanShareGrid("🟩⬛\n🟨🟦"), "🟩⬛\n🟨🟦");
  assert.equal(cleanShareGrid("🟩\nanswer"), "");
  assert.equal(cleanShareGrid("🟩\n"), "");
  assert.equal(cleanShareGrid("🟩".repeat(513)), "");
  const categories = [1, 2, 3, 4].map(level => ({
    level, title: `Secret ${level}`, words: [1, 2, 3, 4].map(n => `W${level}${n}`)
  }));
  assert.equal(linksGuessRow(["W11", "W21", "W31", "W41"], categories), "🟨🟩🟦🟪");
  assert.equal(linksGuessRow(["W11", "W21", "W31", "missing"], categories), "");
  assert.equal(atlasGuessGrid([
    { code: "A", km: 499 }, { code: "B", km: 500 }, { code: "C", km: 2000 },
    { code: "D", km: 5000 }, { code: "X", km: 0 }
  ], "X"), "🟥🟧🟨⬜🟩");
  assert.equal(formatAtlasShareGrid("⬜🟧🟩"), "⬜🟧🟩");
  assert.equal(formatAtlasShareGrid("⬜\nsecret\n🟩"), "");
  const scorecards = [...formatGameScorecards("2026-12-15", {
    wordsmith: { solved: true, guesses: 1, share: "🟩🟩🟩🟩🟩" },
    links: { solved: false, mistakes: 4, share: "🟨🟩🟦🟪" },
    atlas: { solved: true, guesses: 3, share: "⬜\n🟧\n🟩" }
  })].join("\n\n");
  assert.match(scorecards, /🐞 Wordsmith \(2026-12-15\) — 1\/6\n🟩🟩🟩🟩🟩/u);
  assert.match(scorecards, /🐞 Links \(2026-12-15\) — not solved\n🟨🟩🟦🟪/u);
  assert.match(scorecards, /🐞 Atlas \(2026-12-15\) — 3 guesses 🌍\n⬜🟧🟩/u);
  const crosswordCards = [...formatGameScorecards("2026-12-15", {
    mini: { solved: true, seconds: 42, share: "🟩⬛" },
    midi: { solved: true, seconds: 120 },
    daily: { solved: true, seconds: 315, share: "⬜⬛" }
  })];
  assert.deepEqual(crosswordCards, [
    "🐞 The Mini (2026-12-15) — ⏱️ 42s",
    "🐞 The Midi (2026-12-15) — ⏱️ 120s",
    "🐞 Daily Crossword (2026-12-15) — ⏱️ 315s"
  ]);

  let shared = "";
  let result;
  let priorResults = {};
  const links = new vm.SourceTextModule(fs.readFileSync("js/games/links.js", "utf8"), { context });
  await links.link(specifier => specifier.includes("share-cards") ? cards :
    new vm.SyntheticModule(["recordGameResult", "getSavedResults", "showToast", "shareResultText", "saveGameState", "reportGameStorageError"], function () {
      this.setExport("recordGameResult", (key, value) => { result = value; });
      this.setExport("getSavedResults", () => priorResults);
      this.setExport("showToast", () => {});
      this.setExport("shareResultText", text => { shared = text; });
      this.setExport("saveGameState", (key, state) => localStorage.setItem(key, JSON.stringify(state)));
      this.setExport("reportGameStorageError", error => { throw error; });
    }, { context }));
  await links.evaluate();
  const container = new Element();
  const playMistake = () => {
    const grid = container.querySelector("#links-grid");
    for (const word of ["W11", "W21", "W31", "W41"]) {
      grid.children.find(button => button.textContent === word).dispatchEvent(new Event("click"));
    }
    container.querySelector("#links-submit-btn").dispatchEvent(new Event("click"));
  };
  links.namespace.initLinks(container, { categories }, "2026-12-15");
  playMistake();
  links.namespace.initLinks(container, { categories }, "2026-12-15");
  playMistake();
  playMistake();
  playMistake();
  container.querySelector("#links-share-btn").dispatchEvent(new Event("click"));
  assert.equal(result.solved, false);
  assert.equal(result.share, Array(4).fill("🟨🟩🟦🟪").join("\n"));
  assert.ok(shared.includes(result.share));
  assert.doesNotMatch(shared, /Secret|W11/);
  assert.match(container.html, /Share result/);
  assert.doesNotMatch(container.html, /Share My Scores/);
  priorResults = { links: { solved: false, mistakes: 4 } };
  links.namespace.initLinks(container, { categories }, "2026-12-16");
  assert.equal(container.querySelector("#links-submit-btn").disabled, true);
  container.querySelector("#links-share-btn").dispatchEvent(new Event("click"));
  assert.match(shared, /Guess history unavailable/);
  assert.doesNotMatch(shared, /Secret|W11/);
  priorResults = {};
  result = undefined;
  data.set("dc_links_2026-12-17", JSON.stringify({
    order: categories.flatMap(category => category.words),
    solvedTitles: categories.map(category => category.title),
    mistakes: 1, over: true, lost: false,
    shareRows: ["🟨🟨🟨🟨"], historyComplete: true
  }));
  links.namespace.initLinks(container, { categories }, "2026-12-17");
  assert.equal(result.solved, true);
  assert.equal(result.mistakes, 1);
  assert.equal(result.share, "🟨🟨🟨🟨");
  result = undefined;
  priorResults = { links: { solved: true, mistakes: 1 } };
  links.namespace.initLinks(container, { categories }, "2026-12-17");
  assert.equal(result, undefined);
  priorResults = {};
  data.set("dc_links_2026-12-18", JSON.stringify({
    order: categories.flatMap(category => category.words),
    solvedTitles: [], mistakes: 3, over: true, lost: true
  }));
  links.namespace.initLinks(container, { categories }, "2026-12-18");
  assert.equal(result, undefined);

  const atlas = new vm.SourceTextModule(fs.readFileSync("js/games/atlas.js", "utf8"), { context });
  await atlas.link(specifier => specifier.includes("share-cards") ? cards :
    new vm.SyntheticModule(["recordGameResult", "getSavedResults", "showToast", "shareResultText", "saveGameState", "reportGameStorageError"], function () {
      this.setExport("recordGameResult", (key, value) => { result = value; });
      this.setExport("getSavedResults", () => priorResults);
      this.setExport("saveGameState", (key, state) => localStorage.setItem(key, JSON.stringify(state)));
      this.setExport("shareResultText", text => { shared = text; });
      for (const name of ["showToast", "reportGameStorageError"]) {
        this.setExport(name, () => {});
      }
    }, { context }));
  await atlas.evaluate();
  const country = { code: "X", name: "Example", lat: 0, lon: 0 };
  const atlasPuzzle = { target: country, countries: [country] };
  data.set("dc_atlas_2026-12-18", JSON.stringify({
    solved: true, guesses: [{ code: "X", km: 0, dir: "🎯" }]
  }));
  priorResults = {};
  atlas.namespace.initAtlas(new Element(), atlasPuzzle, "2026-12-18");
  assert.equal(result.solved, true);
  assert.equal(result.guesses, 1);
  assert.equal(result.share, "🟩");
  result = undefined;
  priorResults = { atlas: { solved: true, guesses: 1 } };
  atlas.namespace.initAtlas(new Element(), atlasPuzzle, "2026-12-18");
  assert.equal(result, undefined);
  priorResults = { atlas: { solved: true, guesses: 3, share: "⬜\n🟧\n🟩" } };
  const savedAtlas = new Element();
  atlas.namespace.initAtlas(savedAtlas, atlasPuzzle, "2026-12-20");
  savedAtlas.querySelector("#atlas-share-btn").dispatchEvent(new Event("click"));
  assert.match(shared, /🌍\n⬜🟧🟩\n/u);
  priorResults = {};
  data.set("dc_atlas_2026-12-19", JSON.stringify({
    solved: true, guesses: []
  }));
  atlas.namespace.initAtlas(new Element(), atlasPuzzle, "2026-12-19");
  assert.equal(result, undefined);
})().catch(error => { console.error(error); process.exitCode = 1; });
