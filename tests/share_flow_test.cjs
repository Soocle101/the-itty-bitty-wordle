const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

const source = fs.readFileSync("js/app.js", "utf8");
const start = source.indexOf("export function shareResultText");
const end = source.indexOf("\nexport function getSavedResults", start);
assert.ok(start >= 0 && end > start);

const events = [];
const field = { value: "", focus() { events.push("focus"); }, select() { events.push("select"); } };
const dialog = { open: false };
const status = { textContent: "old status" };
const context = {
  document: {
    getElementById: id => ({
      "modal-share-fallback": dialog,
      "share-fallback-text": field,
      "share-fallback-status": status
    })[id]
  },
  openModalSafe: modal => { modal.open = true; events.push("open"); }
};
vm.runInNewContext(source.slice(start, end).replace("export ", ""), context);

context.shareResultText("game scorecard");
assert.equal(field.value, "game scorecard");
assert.equal(status.textContent, "");
assert.deepEqual(events.splice(0), ["open", "focus", "select"]);

status.textContent = "old status";
context.shareResultText("leaderboard scorecard");
assert.equal(field.value, "leaderboard scorecard");
assert.equal(status.textContent, "");
assert.deepEqual(events.splice(0), ["focus", "select"]);
