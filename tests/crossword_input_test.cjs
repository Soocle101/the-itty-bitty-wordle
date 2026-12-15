const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

class Classes {
  constructor() { this.values = new Set(); }
  contains(name) { return this.values.has(name); }
  add(name) { this.values.add(name); }
  remove(name) { this.values.delete(name); }
  toggle(name, force) {
    if (force === undefined ? !this.contains(name) : force) this.add(name);
    else this.remove(name);
  }
}

class Element extends EventTarget {
  constructor(fragment = false) {
    super();
    this.fragment = fragment;
    this.children = [];
    this.classList = new Classes();
    this.style = {};
    this.textContent = "";
    this.value = "";
  }
  appendChild(child) {
    if (child.fragment) this.children.push(...child.children);
    else this.children.push(child);
  }
  focus() { document.activeElement = this; }
}

const document = new EventTarget();
document.body = new Element();
document.createElement = () => new Element();
document.createDocumentFragment = () => new Element(true);
document.querySelector = () => null;
const window = new EventTarget();
window.innerWidth = 800;
const nodes = new Map();
const container = new Element();
const ownButton = {};
container.contains = target => target === ownButton;
container.classList.add("active");
container.clientWidth = 500;
container.querySelector = selector => {
  if (!nodes.has(selector)) nodes.set(selector, new Element());
  return nodes.get(selector);
};
const storage = new Map();
const localStorage = {
  getItem: key => storage.get(key) || null,
  setItem: (key, value) => storage.set(key, value)
};
function event(type, props = {}) {
  const result = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(result, props);
  return result;
}

(async () => {
  const context = vm.createContext({
    document, window, localStorage, AbortController, setTimeout, clearTimeout,
    setInterval: () => 1, clearInterval: () => {}
  });
  const module = new vm.SourceTextModule(fs.readFileSync("js/games/crosswords.js", "utf8"), { context });
  await module.link(() => new vm.SyntheticModule(
    ["showToast", "recordGameResult", "shareResultText"],
    function () {
      for (const name of ["showToast", "recordGameResult", "shareResultText"])
        this.setExport(name, () => {});
    }, { context }
  ));
  await module.evaluate();
  module.namespace.initCrossword(container, {
    size: 3, grid: ["CAT", "ARE", "TEN"],
    across: [{ row: 0, col: 0, answer: "CAT", num: 1, clue: "First" }],
    down: [{ row: 0, col: 0, answer: "CAT", num: 1, clue: "Down" }]
  }, "mini", "2026-12-15");
  const proxy = nodes.get("#cw-kb-proxy-mini");
  proxy.focus();
  const entries = () => JSON.parse(storage.get("dc_cw_mini_2026-12-15")).entries;

  document.dispatchEvent(event("keydown", { key: "a" }));
  proxy.value = "a";
  proxy.dispatchEvent(event("input", { inputType: "insertText", isComposing: false }));
  assert.deepEqual(entries(), { "0,0": "A" });

  document.dispatchEvent(event("keydown", { key: "b" }));
  proxy.value = "b";
  proxy.dispatchEvent(event("input", { inputType: "insertText", isComposing: false }));
  assert.deepEqual(entries(), { "0,0": "A", "0,1": "B" });

  proxy.dispatchEvent(event("compositionstart"));
  proxy.value = "c";
  proxy.dispatchEvent(event("input", { inputType: "insertCompositionText", isComposing: true }));
  proxy.dispatchEvent(event("compositionend", { data: "c" }));
  proxy.value = "c";
  proxy.dispatchEvent(event("input", { inputType: "insertText", isComposing: false }));
  assert.deepEqual(entries(), { "0,0": "A", "0,1": "B", "0,2": "C" });

  proxy.dispatchEvent(event("beforeinput", { inputType: "deleteContentBackward" }));
  assert.deepEqual(entries(), { "0,0": "A", "0,1": "B" });

  document.closest = () => ({});
  document.dispatchEvent(event("keydown", { key: "x" }));
  assert.deepEqual(entries(), { "0,0": "A", "0,1": "B" });
  document.closest = () => null;
  document.dispatchEvent(event("keydown", { key: "a", ctrlKey: true }));
  assert.deepEqual(entries(), { "0,0": "A", "0,1": "B" });
  document.activeElement = ownButton;
  document.closest = selector => selector === "button" ? ownButton : null;
  document.dispatchEvent(event("keydown", { key: "z" }));
  assert.deepEqual(entries(), { "0,0": "A", "0,1": "B", "0,2": "Z" });
})().catch(error => { console.error(error); process.exitCode = 1; });
