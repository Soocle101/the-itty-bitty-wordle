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
  set innerHTML(value) { this.children = []; this.nodes.clear(); }
  querySelector(selector) {
    if (!this.nodes.has(selector)) this.nodes.set(selector, new Element());
    return this.nodes.get(selector);
  }
  appendChild(child) { this.children.push(child); }
  append(...children) { this.children.push(...children); }
}

(async () => {
  const data = new Map();
  const localStorage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value)
  };
  const document = { createElement: () => new Element() };
  const context = vm.createContext({ document, localStorage });
  const cards = new vm.SourceTextModule(fs.readFileSync("js/share-cards.js", "utf8"), { context });
  await cards.link(() => {});
  await cards.evaluate();
  const { cleanShareGrid, linksGuessRow, atlasGuessGrid, crosswordShareGrid, formatGameScorecards } = cards.namespace;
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
  ], "X"), "🟥\n🟧\n🟨\n⬜\n🟩");
  assert.equal(crosswordShareGrid(2, new Set(["0,0", "1,1"]), true), "⬜⬛\n⬛⬜");
  const scorecards = [...formatGameScorecards("2026-12-15", {
    wordsmith: { solved: true, guesses: 1, share: "🟩🟩🟩🟩🟩" },
    links: { solved: false, mistakes: 4, share: "🟨🟩🟦🟪" },
    atlas: { solved: true, guesses: 3, share: "⬜\n🟧\n🟩" }
  })].join("\n\n");
  assert.match(scorecards, /🐞 Wordsmith \(2026-12-15\) — 1\/6\n🟩🟩🟩🟩🟩/u);
  assert.match(scorecards, /🐞 Links \(2026-12-15\) — not solved\n🟨🟩🟦🟪/u);
  assert.match(scorecards, /🐞 Atlas \(2026-12-15\) — 3 guesses 🌍\n⬜\n🟧\n🟩/u);

  let shared = "";
  let result;
  let priorResults = {};
  let scoreShares = 0;
  const links = new vm.SourceTextModule(fs.readFileSync("js/games/links.js", "utf8"), { context });
  await links.link(specifier => specifier.includes("share-cards") ? cards :
    new vm.SyntheticModule(["recordGameResult", "getSavedResults", "showToast", "shareResultText", "shareMyScorecard", "saveGameState", "reportGameStorageError"], function () {
      this.setExport("recordGameResult", (key, value) => { result = value; });
      this.setExport("getSavedResults", () => priorResults);
      this.setExport("showToast", () => {});
      this.setExport("shareResultText", text => { shared = text; });
      this.setExport("shareMyScorecard", () => { scoreShares++; });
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
  container.querySelector("#links-share-scores-btn").dispatchEvent(new Event("click"));
  assert.equal(scoreShares, 1);
  priorResults = { links: { solved: false, mistakes: 4 } };
  links.namespace.initLinks(container, { categories }, "2026-12-16");
  assert.equal(container.querySelector("#links-submit-btn").disabled, true);
  container.querySelector("#links-share-btn").dispatchEvent(new Event("click"));
  assert.match(shared, /Guess history unavailable/);
  assert.doesNotMatch(shared, /Secret|W11/);
})().catch(error => { console.error(error); process.exitCode = 1; });
