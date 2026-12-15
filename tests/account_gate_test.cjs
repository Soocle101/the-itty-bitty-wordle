const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

const source = fs.readFileSync("js/app.js", "utf8");
const start = source.indexOf("subscribeAuthState(user => {");
const end = source.indexOf("\n});", start);
assert.ok(start >= 0 && end > start);
const makeElement = () => ({
  classList: { add() {}, remove() {}, toggle() {} },
  value: "", textContent: "", open: false
});
const nodes = new Map();
const welcomeModal = makeElement();
let callback;
let visible = false;
const refreshes = [];
const context = {
  subscribeAuthState: fn => { callback = fn; },
  document: {
    documentElement: { toggleAttribute: (_name, value) => { visible = value; } },
    getElementById: id => {
      if (!nodes.has(id)) nodes.set(id, makeElement());
      return nodes.get(id);
    }
  },
  currentAuthIdentity: null, currentAuthUser: null, identityReady: false, saveScope: "guest",
  deleteAccountMethods: makeElement(), deletePassword: makeElement(), deleteAccountStatus: makeElement(),
  authStatus: makeElement(), passwordInput: makeElement(), welcomePasswordInput: makeElement(),
  authMessage: makeElement(), welcomeMessage: makeElement(), usernameInput: makeElement(),
  welcomeModal, latestMaintenance: { enabled: false }, firebaseAvailable: true,
  localStorage: { setItem() {} }, profileLoadSequence: 0,
  isMaintenanceOwner: () => false,
  playerScope: user => user ? `account:${user.uid}` : "guest",
  refreshPlayerGames: () => refreshes.push(context.identityReady),
  setAutomaticBackupContext() {},
  reportGameStorageError: error => { throw error; },
  setAdminSessionUnlocked() {}, closeModalSafe: modal => { modal.open = false; },
  openModalSafe: modal => { modal.open = true; },
  setPlayerName() {}, setProfileLabel() {}, loadAccountName() {},
  getPlayerName: () => "Anonymous", showProfileNameState() {}
};
vm.runInNewContext(source.slice(start, end + 4), context);
callback(null);
assert.equal(visible, false);
assert.equal(context.identityReady, false);
assert.equal(welcomeModal.open, true);
assert.deepEqual(refreshes, []);
callback({ uid: "alice", email: "alice@example.test", isAnonymous: false, providerData: [] });
assert.equal(visible, true);
assert.equal(context.identityReady, true);
assert.equal(welcomeModal.open, false);
assert.deepEqual(refreshes, [true]);
callback(null);
assert.equal(visible, false);
assert.equal(context.identityReady, false);
assert.equal(welcomeModal.open, true);
assert.deepEqual(refreshes, [true, false]);
