const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

class Element extends EventTarget {
  constructor() {
    super();
    this.attributes = new Map();
    this.children = [];
    this.nodes = new Map();
    this.classList = { add() {}, remove() {} };
    this.value = "";
    this.textContent = "";
  }
  set innerHTML(value) { this.children = []; }
  querySelector(selector) {
    if (!this.nodes.has(selector)) this.nodes.set(selector, new Element());
    return this.nodes.get(selector);
  }
  setAttribute(name, value) { this.attributes.set(name, value); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  appendChild(child) { this.children.push(child); }
  append(...children) { this.children.push(...children); }
  replaceChildren(fragment) { this.children = fragment.children; }
  requestSubmit() { this.dispatchEvent(new Event("submit", { cancelable: true })); }
}

(async () => {
  const countries = [
    { code: "A", name: "Alpha", lat: 0, lon: 0 },
    { code: "B", name: "Beta", lat: 0, lon: 5 },
    { code: "C", name: "Gamma", lat: 0, lon: 60 }
  ];
  const features = countries.map(country => ({
    code: country.code, name: country.name, path: "M0 0", neighbors: country.code === "A" ? ["B"] : []
  }));
  let resolveFetch;
  const saves = new Map();
  const results = [];
  const document = {
    createElement: () => new Element(),
    createElementNS: () => new Element(),
    createDocumentFragment: () => new Element()
  };
  const context = vm.createContext({
    document, window: new EventTarget(), AbortController, console,
    localStorage: { getItem: key => saves.get(key) ?? null },
    fetch: () => new Promise(resolve => { resolveFetch = resolve; })
  });
  const module = new vm.SourceTextModule(fs.readFileSync("js/games/atlas.js", "utf8"), { context });
  await module.link(specifier => specifier.includes("share-cards")
    ? new vm.SyntheticModule(["atlasGuessGrid", "formatAtlasShareGrid"], function () {
      this.setExport("atlasGuessGrid", () => "");
      this.setExport("formatAtlasShareGrid", () => "");
    }, { context })
    : new vm.SyntheticModule(
      ["recordGameResult", "getSavedResults", "showToast", "shareResultText", "saveGameState", "reportGameStorageError"],
      function () {
        this.setExport("recordGameResult", (key, result) => results.push(result));
        this.setExport("getSavedResults", () => ({}));
        this.setExport("saveGameState", (key, state) => saves.set(key, JSON.stringify(state)));
        for (const name of ["showToast", "shareResultText", "reportGameStorageError"]) this.setExport(name, () => {});
      }, { context }));
  await module.evaluate();

  const container = new Element();
  module.namespace.initAtlas(container, { target: countries[0], countries }, "2026-12-16");
  resolveFetch({ ok: true, json: async () => ({ countries: features }) });
  await new Promise(resolve => setImmediate(resolve));
  const map = container.querySelector("#atlas-map");
  const boundaries = container.querySelector("#atlas-boundaries");
  const [alpha, beta, gamma] = boundaries.children;
  map.setAttribute("viewBox", "100 50 480 274");
  beta.dispatchEvent(new Event("click"));
  assert.equal(boundaries.children[1], beta);
  assert.equal(boundaries.children[0], alpha);
  assert.equal(map.getAttribute("viewBox"), "100 50 480 274");
  assert.equal(beta.getAttribute("class"), "atlas-country atlas-country-close");
  assert.equal(beta.getAttribute("aria-label"), "Beta · Bordering country");
  assert.equal(beta.getAttribute("role"), null);
  assert.equal(gamma.getAttribute("role"), "button");
  beta.dispatchEvent(new Event("click"));
  assert.equal(JSON.parse(saves.get("dc_atlas_2026-12-16")).guesses.length, 1);

  const keydown = new Event("keydown", { cancelable: true });
  Object.defineProperty(keydown, "key", { value: "Enter" });
  alpha.dispatchEvent(keydown);
  assert.equal(boundaries.children[0], alpha);
  assert.equal(alpha.getAttribute("class"), "atlas-country atlas-country-target");
  assert.equal(alpha.getAttribute("aria-label"), "Alpha · 🎯 Target");
  assert.equal(gamma.getAttribute("tabindex"), null);
  assert.equal(gamma.getAttribute("role"), null);
  gamma.dispatchEvent(new Event("click"));
  assert.equal(JSON.parse(saves.get("dc_atlas_2026-12-16")).guesses.length, 2);
  assert.equal(results.length, 1);

  const late = new Element();
  module.namespace.initAtlas(late, { target: countries[0], countries }, "2026-12-17");
  late.querySelector("#atlas-input").value = "Gamma";
  late.querySelector("#atlas-form").requestSubmit();
  resolveFetch({ ok: true, json: async () => ({ countries: features }) });
  await new Promise(resolve => setImmediate(resolve));
  const lateGamma = late.querySelector("#atlas-boundaries").children[2];
  assert.equal(lateGamma.getAttribute("class"), "atlas-country atlas-country-guessed");
  assert.equal(lateGamma.getAttribute("role"), null);

  const restored = new Element();
  module.namespace.initAtlas(restored, { target: countries[0], countries }, "2026-12-17");
  resolveFetch({ ok: true, json: async () => ({ countries: features }) });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(restored.querySelector("#atlas-boundaries").children[2].getAttribute("class"), "atlas-country atlas-country-guessed");
  assert.equal(restored.querySelector("#atlas-status").textContent, "Guesses so far: 1");

  const lateSolved = new Element();
  module.namespace.initAtlas(lateSolved, { target: countries[0], countries }, "2026-12-18");
  lateSolved.querySelector("#atlas-input").value = "Alpha";
  lateSolved.querySelector("#atlas-form").requestSubmit();
  resolveFetch({ ok: true, json: async () => ({ countries: features }) });
  await new Promise(resolve => setImmediate(resolve));
  const [lateAlpha, lateBeta] = lateSolved.querySelector("#atlas-boundaries").children;
  assert.equal(lateAlpha.getAttribute("class"), "atlas-country atlas-country-target");
  assert.equal(lateBeta.getAttribute("role"), null);
})().catch(error => { console.error(error); process.exitCode = 1; });
