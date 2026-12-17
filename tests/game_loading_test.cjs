const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

(async () => {
  const source = fs.readFileSync("js/app.js", "utf8");
  const nodes = new Map();
  function element() {
    const classes = new Set();
    return {
      classList: {
        add: name => classes.add(name), remove: name => classes.delete(name),
        contains: name => classes.has(name)
      },
      addEventListener(name, callback) { this[name] = callback; },
      append(...children) { this.children = children; },
      replaceChildren(...children) { this.children = children; },
      textContent: "", children: [], value: ""
    };
  }
  const document = {
    getElementById(id) { if (!nodes.has(id)) nodes.set(id, element()); return nodes.get(id); },
    createElement: element
  };
  let fails = true;
  const context = {
    document, identityReady: true, puzzleData: { wordsmith: {} }, mountedTabs: new Set(),
    activeDate: "2026-12-15", saveScope: "account:alice",
    playerSaveKey: (_scope, key) => key,
    initWordsmith: () => { if (fails) throw new Error("temporary"); },
    console: { error() {} }, clearInterval() {}
  };
  const start = source.indexOf("function mountTab(gameKey)");
  const end = source.indexOf("\nfunction unmountPlayerGames", start);
  assert.ok(start >= 0 && end > start);
  vm.runInNewContext(source.slice(start, end), context);
  context.mountTab("wordsmith");
  assert.equal(context.mountedTabs.has("wordsmith"), false);
  const card = nodes.get("view-wordsmith").children[0];
  assert.match(card.children[0].textContent, /could not load/);
  fails = false;
  card.children[1].click();
  assert.equal(context.mountedTabs.has("wordsmith"), true);

  let fetchFails = true;
  Object.assign(context, {
    editionLoadSequence: 0, editionCache: new Map(), failedEdition: null,
    activeTab: "wordsmith", puzzleData: null, activeDate: null,
    fetch: async () => ({ ok: !fetchFails, status: 503, json: async () => ({ date: "2026-12-15" }) }),
    isValidEdition: () => true, updateBadges() {}, mountTab() {}, showToast() {}, setAutomaticBackupContext() {}
  });
  const editionStart = source.indexOf("async function loadEdition(");
  const editionEnd = source.indexOf("\n// Tab Navigation", editionStart);
  assert.ok(editionStart >= 0 && editionEnd > editionStart);
  vm.runInNewContext(source.slice(editionStart, editionEnd), context);
  await context.loadEdition();
  assert.match(nodes.get("edition-load-message").textContent, /could not be loaded/);
  assert.equal(nodes.get("edition-load-status").classList.contains("hidden"), false);
  assert.equal(nodes.get("retry-edition-load").classList.contains("hidden"), false);
  fetchFails = false;
  await context.loadEdition(null, true);
  assert.equal(nodes.get("edition-load-status").classList.contains("hidden"), true);
  assert.equal(context.activeDate, "2026-12-15");
  let refreshed = false;
  nodes.get("modal-admin").open = true;
  context.renderAdminPanel = () => { refreshed = true; };
  await context.loadEdition(null, true);
  assert.equal(refreshed, true);
})().catch(error => { console.error(error); process.exitCode = 1; });
