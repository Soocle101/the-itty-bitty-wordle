const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

class Element extends EventTarget {
  constructor() {
    super();
    this.classList = { add() {}, remove() {}, contains: name => name === "active" };
    this.children = [];
    this.isConnected = true;
    this.textContent = "";
    this.nodes = new Map();
  }
  set innerHTML(value) { this.children = []; this.nodes.clear(); }
  querySelector(selector) {
    if (!this.nodes.has(selector)) this.nodes.set(selector, new Element());
    return this.nodes.get(selector);
  }
  appendChild(child) { this.children.push(child); }
  closest() { return this; }
}

const window = new EventTarget();
let focusedButton = null;
let modalOpen = false;
window.closest = selector => selector === "button" ? focusedButton : null;
const document = {
  body: new Element(),
  createElement: () => new Element(),
  querySelector: () => modalOpen ? {} : null
};
document.body.classList.contains = () => false;
const container = new Element();
const ownButton = {};
container.contains = target => target === ownButton;
const storage = new Map();
let priorResults = {};
let shared = "";
let scoreShares = 0;
const recovered = [];
const localStorage = {
  getItem: key => storage.get(key) || null,
  setItem: (key, value) => storage.set(key, value)
};
function keydown(key) {
  const event = new Event("keydown", { cancelable: true });
  event.key = key;
  window.dispatchEvent(event);
}

(async () => {
  const context = vm.createContext({ window, document, localStorage, AbortController, console });
  const module = new vm.SourceTextModule(fs.readFileSync("js/games/wordsmith.js", "utf8"), { context });
  await module.link(specifier => specifier.includes("wordsmith-dictionary")
    ? new vm.SyntheticModule(["loadWordsmithDictionary"], function () {
      this.setExport("loadWordsmithDictionary", async () => []);
    }, { context })
    : specifier.includes("share-cards")
      ? new vm.SourceTextModule(fs.readFileSync("js/share-cards.js", "utf8"), { context })
    : new vm.SyntheticModule(["recordGameResult", "getSavedResults", "showToast", "shareResultText", "shareMyScorecard", "saveGameState", "reportGameStorageError"], function () {
      this.setExport("getSavedResults", () => priorResults);
      this.setExport("shareResultText", text => { shared = text; });
      this.setExport("shareMyScorecard", () => { scoreShares++; });
      this.setExport("recordGameResult", (key, result) => recovered.push({ key, result }));
      this.setExport("saveGameState", (key, state) => localStorage.setItem(key, JSON.stringify(state)));
      for (const name of ["showToast", "reportGameStorageError"])
        this.setExport(name, () => {});
    }, { context }));
  await module.evaluate();
  storage.set("dc_ws_2026-12-14", JSON.stringify({
    guesses: [], current: "A", solved: false, over: false, hintShown: true
  }));
  module.namespace.initWordsmith(container, { answer: "HELLO" }, "2026-12-14");
  const keyboardRow = container.querySelector("#ws-keyboard").children[0];
  keydown("q");
  assert.equal(JSON.parse(storage.get("dc_ws_2026-12-14")).current, "AQ");
  assert.equal("hintShown" in JSON.parse(storage.get("dc_ws_2026-12-14")), false);
  focusedButton = ownButton;
  keydown("b");
  assert.equal(JSON.parse(storage.get("dc_ws_2026-12-14")).current, "AQB");
  focusedButton = {};
  keydown("c");
  modalOpen = true;
  focusedButton = null;
  keydown("d");
  assert.equal(JSON.parse(storage.get("dc_ws_2026-12-14")).current, "AQB");
  modalOpen = false;
  const keyboardReused = container.querySelector("#ws-keyboard").children[0] === keyboardRow;
  const before = storage.get("dc_ws_2026-12-14");
  module.namespace.initWordsmith(container, { answer: "WORLD" }, "2026-12-15");
  keydown("z");
  assert.equal(storage.get("dc_ws_2026-12-14"), before);
  assert.equal(JSON.parse(storage.get("dc_ws_2026-12-15")).current, "Z");
  assert.ok(keyboardReused);
  priorResults = { wordsmith: { solved: false, guesses: 6 } };
  module.namespace.initWordsmith(container, { answer: "HELLO" }, "2026-12-16");
  keydown("z");
  assert.equal(storage.has("dc_ws_2026-12-16"), false);
  priorResults = {};
  storage.set("dc_ws_2026-12-17", JSON.stringify({
    guesses: ["ALLEY", "HELLO"], current: "", solved: true, over: true
  }));
  module.namespace.initWordsmith(container, { answer: "HELLO" }, "2026-12-17");
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].key, "wordsmith");
  assert.equal(recovered[0].result.solved, true);
  assert.equal(recovered[0].result.guesses, 2);
  assert.match(recovered[0].result.share, /🟩🟩🟩🟩🟩/u);
  container.querySelector("#ws-share-btn").dispatchEvent(new Event("click"));
  assert.match(shared, /⬛🟨🟩🟨⬛\n🟩🟩🟩🟩🟩/u);
  assert.doesNotMatch(shared, /ALLEY|HELLO/);
  container.querySelector("#ws-share-scores-btn").dispatchEvent(new Event("click"));
  assert.equal(scoreShares, 1);
  priorResults = { wordsmith: { solved: true, guesses: 2 } };
  module.namespace.initWordsmith(container, { answer: "HELLO" }, "2026-12-17");
  assert.equal(recovered.length, 1);
  priorResults = {};
  storage.set("dc_ws_2026-12-18", JSON.stringify({
    guesses: ["ALLEY"], solved: true, over: true
  }));
  module.namespace.initWordsmith(container, { answer: "HELLO" }, "2026-12-18");
  assert.equal(recovered.length, 1);
  storage.set("dc_ws_2026-12-19", JSON.stringify({
    guesses: ["ALLEY", "BREAD", "CRANE", "DREAM", "FLOOD", "GHOST"],
    solved: false, over: true
  }));
  module.namespace.initWordsmith(container, { answer: "HELLO" }, "2026-12-19");
  assert.equal(recovered.length, 2);
  assert.equal(recovered[1].result.solved, false);
  assert.equal(recovered[1].result.guesses, 6);
})().catch(error => { console.error(error); process.exitCode = 1; });
