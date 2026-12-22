const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

const source = fs.readFileSync("js/app.js", "utf8");
const start = source.indexOf("function renderAdminAnswers(");
const end = source.indexOf("\nasync function requestAdminAccess()", start);
assert.ok(start >= 0 && end > start);
const nodes = new Map();
const document = {
  getElementById(id) {
    if (!nodes.has(id)) nodes.set(id, { textContent: "", innerHTML: "" });
    return nodes.get(id);
  },
  body: { classList: { contains: () => false } }
};
const edition = (date, answer) => ({
  date,
  wordsmith: { answer },
  atlas: { target: { name: "Canada" } },
  links: { categories: [
    { title: "Colors", words: ["RED", "BLUE", "GREEN", "GOLD"] },
    { title: "<other>", words: ["ONE", "TWO", "THREE", "FOUR"] }
  ] },
  crosswords: { mini: { answer: "DO NOT DISPLAY" } }
});
let unlocked = false;
const context = {
  document, isAdminSessionUnlocked: () => unlocked, applyMaintenanceView() {},
  puzzleData: edition("2026-12-17", "WORDS"), activeDate: "2026-12-17",
  localStorage: { length: 0, getItem: () => null }, mountedTabs: new Set(),
  getPlayerName: () => "", activeTab: "wordsmith", latestMaintenance: null,
  editionCache: new Map(), getSavedResults: () => ({})
};
vm.runInNewContext(source.slice(start, end), context);
context.renderAdminPanel();
assert.equal(nodes.size, 0);
unlocked = true;
context.renderAdminPanel();
assert.equal(nodes.get("admin-answers-date").textContent, "Edition: 2026-12-17");
const content = nodes.get("admin-answers-content");
assert.match(content.textContent, /Wordsmith: WORDS/);
assert.match(content.textContent, /Atlas: Canada/);
assert.match(content.textContent, /Colors: RED, BLUE, GREEN, GOLD/);
assert.match(content.textContent, /<other>: ONE, TWO, THREE, FOUR/);
assert.doesNotMatch(content.textContent, /DO NOT DISPLAY/);
assert.equal(content.innerHTML, "");
context.puzzleData = edition("2026-12-16", "OLDER");
context.renderAdminPanel();
assert.equal(nodes.get("admin-answers-date").textContent, "Edition: 2026-12-16");
assert.match(content.textContent, /Wordsmith: OLDER/);
assert.doesNotMatch(content.textContent, /WORDS/);
context.puzzleData = null;
context.renderAdminPanel();
assert.equal(nodes.get("admin-answers-date").textContent, "No edition loaded.");
assert.equal(content.textContent, "");
const actualEdition = JSON.parse(fs.readFileSync("data/daily.json", "utf8"));
context.puzzleData = actualEdition;
context.renderAdminPanel();
assert.equal(nodes.get("admin-answers-date").textContent, `Edition: ${actualEdition.date}`);
if (actualEdition.evil) {
  assert.match(content.textContent, /--- EVIL BITTY ---/);
  assert.match(content.textContent, new RegExp(`Absurdle \\(pool seed\\): ${actualEdition.evil.wordsmith.answer}`));
}
assert.ok(content.textContent.includes(`Wordsmith: ${actualEdition.wordsmith.answer}`));
assert.ok(content.textContent.includes(`Atlas: ${actualEdition.atlas.target.name}`));
for (const category of actualEdition.links.categories) {
  assert.ok(content.textContent.includes(`${category.title}: ${category.words.join(", ")}`));
}
