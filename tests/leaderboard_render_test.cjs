const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

(async () => {
  const source = fs.readFileSync("js/app.js", "utf8");
  const start = source.indexOf('const lbModal = document.getElementById("modal-leaderboard")');
  const end = source.indexOf("\n// Admin Telemetry", start);
  assert.ok(start >= 0 && end > start);
  class Element {
    constructor() {
      this.handlers = {};
      this.children = [];
      this.classList = { add() {}, remove() {} };
      this.open = false;
    }
    addEventListener(name, callback) { this.handlers[name] = callback; }
    set innerHTML(value) { this.children = []; }
    appendChild(child) {
      if (child.fragment) this.children.push(...child.children);
      else this.children.push(child);
    }
    querySelectorAll() { return []; }
    click() { return this.handlers.click(); }
  }
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  const pending = [];
  const context = {
    document: {
      getElementById: get,
      createElement: () => new Element(),
      createDocumentFragment: () => Object.assign(new Element(), { fragment: true })
    },
    fetchLeaderboard: () => new Promise(resolve => pending.push(resolve)),
    activeDate: "2026-12-29", evilMode: false, currentAuthIdentity: "alice:account", selectedLeaderboardRow: null,
    openModalSafe: modal => { modal.open = true; },
    closeModalSafe: modal => { modal.open = false; modal.handlers.close(); },
    computeTotalPoints: () => 0
  };
  vm.runInNewContext(source.slice(start, end).replace("export function shareMyScorecard()", "function shareMyScorecard()"), context);
  const button = get("btn-leaderboard");
  const row = name => ({ rows: [{ id: name, name, totalScore: 10 }], cloudAvailable: true });
  const first = button.click();
  const second = button.click();
  pending[1](row("Newer"));
  await second;
  pending[0](row("Older"));
  await first;
  assert.equal(get("lb-body").children.length, 1);
  assert.equal(get("lb-body").children[0].children[1].children[0].textContent, "Newer");

  const third = button.click();
  get("close-lb").click();
  pending[2](row("Closed"));
  await third;
  assert.equal(get("lb-body").children.length, 0);

  const fourth = button.click();
  context.evilMode = true;
  pending[3](row("Wrong mode"));
  await fourth;
  assert.equal(get("lb-body").children.length, 0);
  assert.match(get("lb-status").textContent, /Close and reopen/);
})().catch(error => { console.error(error); process.exitCode = 1; });
