"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validateName, createApproveDisplayName, createHideLeaderboardName } = require("../name-moderation");

class HttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function fixture() {
  const docs = new Map();
  const db = {
    doc: path => path,
    async runTransaction(callback) {
      const writes = [];
      const result = await callback({
        get: async path => ({ exists: docs.has(path), data: () => docs.get(path) }),
        set: (path, data, options) => writes.push(() => docs.set(path, options?.merge ? { ...docs.get(path), ...data } : data)),
        update: (path, data) => writes.push(() => docs.set(path, { ...docs.get(path), ...data }))
      });
      writes.forEach(write => write());
      return result;
    }
  };
  const request = (uid, data) => ({
    auth: { uid, token: { firebase: { sign_in_provider: "password" } } }, data
  });
  return {
    docs, request,
    approve: createApproveDisplayName({ db, HttpsError }),
    hide: createHideLeaderboardName({ db, HttpsError })
  };
}

test("screen names and common disguises without rejecting ordinary words", () => {
  for (const name of ["FUCK", "f.u.c.k", "fuuuck", "sh1t", "N4ZI", "Bitchy"]) {
    assert.equal(validateName(name), null, name);
  }
  for (const name of ["Alice", "Classic", "As", "Player 42", "José", "花", "", "    ", "a".repeat(21)]) {
    const accepted = ["Alice", "Classic", "As", "Player 42", "José", "花"].includes(name);
    assert.equal(Boolean(validateName(name)), accepted, name);
  }
});

test("approvals require the correct account, reject unsafe names and respect deletion locks", async () => {
  const f = fixture();
  await assert.rejects(f.approve(f.request("alice", { expectedUid: "bob", name: "Alice" })), { code: "failed-precondition" });
  await assert.rejects(f.approve(f.request("alice", { expectedUid: "alice", name: "sh1t" })), { code: "invalid-argument" });
  assert.equal(f.docs.size, 0);
  assert.deepEqual(await f.approve(f.request("alice", { expectedUid: "alice", name: " Alice " })), { name: "Alice" });
  assert.deepEqual(f.docs.get("moderatedNames/alice"), { name: "Alice" });
  assert.equal(f.docs.get("players/alice/profile/settings").displayName, "Alice");
  f.docs.set("accountDeletionLocks/alice", {});
  await assert.rejects(f.approve(f.request("alice", { expectedUid: "alice", name: "Bob" })), { code: "failed-precondition" });
  assert.equal(f.docs.get("moderatedNames/alice").name, "Alice");
});

test("only owner can hide a name and a hidden name cannot be approved again", async () => {
  const f = fixture();
  const entry = "dailyLeaderboard/2026-12-21/entries/alice";
  f.docs.set(entry, { name: "Problem Name", totalScore: 100 });
  f.docs.set("moderatedNames/alice", { name: "Problem Name" });
  await assert.rejects(f.hide(f.request("alice", { date: "2026-12-21", uid: "alice" })), { code: "permission-denied" });
  const owner = "LOmSHmx5p7bj4vAA0fzedGX1O6C2";
  await f.hide(f.request(owner, { date: "2026-12-21", uid: "alice" }));
  assert.deepEqual(f.docs.get(entry), { name: "Player", totalScore: 100 });
  assert.deepEqual(f.docs.get("moderatedNames/alice"), { blockedName: "Problem Name" });
  await assert.rejects(f.approve(f.request("alice", { expectedUid: "alice", name: "problem.name" })), { code: "invalid-argument" });
  await f.approve(f.request("alice", { expectedUid: "alice", name: "Alice" }));
  assert.equal(f.docs.get("moderatedNames/alice").name, "Alice");
  await assert.rejects(f.hide(f.request(owner, { date: "2026-12-21", uid: "../alice" })), { code: "invalid-argument" });
});
