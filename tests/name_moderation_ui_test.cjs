const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

(async () => {
  const source = fs.readFileSync("js/app.js", "utf8");
  const start = source.indexOf("async function loadAccountName(user)");
  const end = source.indexOf("\nfunction showAuthError", start);
  assert.ok(start >= 0 && end > start);
  const messages = new Set();
  const input = { value: "" };
  const status = { textContent: "", classList: { add: value => messages.add(value) } };
  let state, stored, label, modalOpened;
  const user = { uid: "alice", displayName: "Unapproved" };
  const context = {
    profileLoadSequence: 0, currentAuthUser: user, usernameInput: input,
    authMessage: status, latestMaintenance: { enabled: false }, profileModal: {},
    getAccountDisplayName: async () => { throw Object.assign(new Error("blocked"), { code: "functions/invalid-argument" }); },
    showProfileNameState: value => { state = value; }, setPlayerName: value => { stored = value; },
    setProfileLabel: value => { label = value; }, openModalSafe: () => { modalOpened = true; },
    console: { error() {} }
  };
  vm.runInNewContext(source.slice(start, end), context);
  await context.loadAccountName(user);
  assert.equal(state, "missing");
  assert.equal(stored, "Anonymous");
  assert.equal(label, "Choose name");
  assert.equal(input.value, "");
  assert.match(status.textContent, /choose another/i);
  assert.equal(modalOpened, true);
  context.getAccountDisplayName = async () => "Approved";
  await context.loadAccountName(user);
  assert.equal(state, "ready");
  assert.equal(stored, "Approved");
  assert.equal(input.value, "Approved");
})().catch(error => { console.error(error); process.exitCode = 1; });
