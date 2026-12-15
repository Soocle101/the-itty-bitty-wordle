const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

(async () => {
  const source = fs.readFileSync("js/app.js", "utf8");
  const start = source.indexOf("export async function shareResultText");
  const end = source.indexOf("\nexport function getSavedResults", start);
  assert.ok(start >= 0 && end > start);
  const events = [];
  let copied = false;
  const textarea = { style: {}, setAttribute() {}, select() { events.push("select"); } };
  const navigator = {};
  const document = {
    activeElement: { focus() { events.push("focus"); } },
    createElement: () => textarea,
    body: { appendChild() {}, removeChild() {} },
    execCommand: () => copied
  };
  const context = {
    navigator, document, window: { isSecureContext: true },
    showToast: message => events.push(message),
    console: { warn() {}, error() {} }
  };
  vm.runInNewContext(source.slice(start, end).replace("export ", ""), context);

  navigator.share = async ({ text }) => { events.push(`share:${text}`); };
  navigator.clipboard = { writeText: async () => { events.push("clipboard"); } };
  await context.shareResultText("result");
  assert.deepEqual(events.splice(0), ["share:result"]);

  navigator.share = async () => { throw Object.assign(new Error("cancel"), { name: "AbortError" }); };
  await context.shareResultText("result");
  assert.deepEqual(events.splice(0), []);

  navigator.share = async () => { throw new Error("unavailable"); };
  await context.shareResultText("result");
  assert.deepEqual(events.splice(0), ["clipboard", "Scorecard copied to clipboard!"]);

  navigator.clipboard.writeText = async () => { throw new Error("denied"); };
  await context.shareResultText("result");
  assert.deepEqual(events.splice(0), ["select", "Could not share or copy the scorecard.", "focus"]);

  copied = true;
  await context.shareResultText("result");
  assert.equal(textarea.value, "result");
  assert.deepEqual(events.splice(0), ["select", "Scorecard copied to clipboard!", "focus"]);
})().catch(error => { console.error(error); process.exitCode = 1; });
