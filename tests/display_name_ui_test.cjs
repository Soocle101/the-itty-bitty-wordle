const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

(async () => {
  const source = fs.readFileSync("js/app.js", "utf8");
  const start = source.indexOf("async function loadAccountName(user)");
  const end = source.indexOf("\nfunction showAuthError", start);
  assert.ok(start >= 0 && end > start);
  const input = { value: "" };
  const status = { textContent: "", classList: { add() {} } };
  let state, stored, modalOpened;
  const user = { uid: "alice" };
  const context = {
    profileLoadSequence: 0, currentAuthUser: user, usernameInput: input,
    authMessage: status, latestMaintenance: { enabled: false }, profileModal: {},
    getAccountDisplayName: async () => {
      throw Object.assign(new Error("blocked"), { code: "display-name/inappropriate" });
    },
    showProfileNameState: value => { state = value; }, setPlayerName: value => { stored = value; },
    setProfileLabel() {}, openModalSafe: () => { modalOpened = true; }, console: { error() {} }
  };
  vm.runInNewContext(source.slice(start, end), context);
  await context.loadAccountName(user);
  assert.equal(state, "missing");
  assert.equal(stored, "Anonymous");
  assert.equal(input.value, "");
  assert.match(status.textContent, /choose a different/i);
  assert.equal(modalOpened, true);
  context.getAccountDisplayName = async () => "Alice";
  await context.loadAccountName(user);
  assert.equal(state, "ready");
  assert.equal(stored, "Alice");
  assert.equal(input.value, "Alice");
})().catch(error => { console.error(error); process.exitCode = 1; });
