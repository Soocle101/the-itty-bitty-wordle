"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createAccountDeletion } = require("../deletion");

class HttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function fixture() {
  const now = 1800000000000;
  const events = [];
  let fail = "";
  let enabled = true;
  let lockState = null;
  let recursiveWait;
  const timestamp = {
    serverTimestamp: () => "server-time",
    fromMillis: value => ({ toMillis: () => value }),
    delete: () => "delete-field"
  };
  const db = {
    collection(name) {
      if (name === "accountDeletionLocks") return {
        doc(uid) {
          return {
            uid
          };
        }
      };
      if (name === "players") return { doc: uid => `players/${uid}` };
      if (name === "moderatedNames") return {
        doc: uid => ({ delete: async () => { events.push(["deleteModeration", uid]); } })
      };
      return {
        async listDocuments() {
          events.push(["list", name]);
          if (fail === "list") throw new Error("list failed");
          const count = name === "dailyLeaderboard" ? 301 : 1;
          return Array.from({ length: count }, (_, i) => ({
            collection: entries => ({ doc: uid => `${name}/${i}/${entries}/${uid}` })
          }));
        }
      };
    },
    batch() {
      const refs = [];
      return {
        delete: ref => refs.push(ref),
        async commit() {
          events.push(["batch", refs]);
          if (fail === "batch") throw new Error("batch failed");
        }
      };
    },
    async recursiveDelete(ref) {
      events.push(["recursiveDelete", ref]);
      if (fail === "recursive") throw new Error("recursive delete failed");
      if (recursiveWait) await recursiveWait;
    },
    async runTransaction(callback) {
      return callback({
        get: async () => ({ exists: Boolean(lockState), data: () => lockState }),
        set(ref, value) {
          events.push(["lock", ref.uid, value]);
          if (fail === "lock") throw new Error("lock failed");
          lockState = { ...value };
        },
        update(ref, value) {
          events.push(["updateLock", ref.uid, value]);
          for (const [key, val] of Object.entries(value)) {
            if (val === "delete-field") delete lockState[key];
            else lockState[key] = val;
          }
        }
      });
    }
  };
  const auth = {
    async verifyIdToken(token, checkRevoked) {
      events.push(["verify", token, checkRevoked]);
      if (fail === "verify") throw new Error("revoked");
      return { uid: "alice", auth_time: now / 1000 };
    },
    async deleteUser(uid) {
      events.push(["deleteUser", uid]);
      if (fail === "auth" || fail === "authMissing") throw new Error("auth delete failed");
    },
    async getUser() {
      if (fail === "authMissing") throw Object.assign(new Error("not found"), { code: "auth/user-not-found" });
      return { uid: "alice" };
    }
  };
  const request = {
    auth: { uid: "alice", token: { auth_time: now / 1000, firebase: { sign_in_provider: "password" } } },
    rawRequest: { get: () => "Bearer token" },
    data: { expectedUid: "alice", uid: "other-user" }
  };
  const run = createAccountDeletion({ db, auth, HttpsError, timestamp, clock: () => now, enabled: () => enabled });
  return {
    events, request, run,
    setFailure: value => { fail = value; },
    setEnabled: value => { enabled = value; },
    setRecursiveWait: value => { recursiveWait = value; }
  };
}

test("disabled, guest, stale and revoked requests cannot modify data", async () => {
  const f = fixture();
  f.setEnabled(false);
  await assert.rejects(f.run(f.request), { code: "failed-precondition" });
  f.setEnabled(true);
  f.request.auth.token.firebase.sign_in_provider = "anonymous";
  await assert.rejects(f.run(f.request), { code: "unauthenticated" });
  f.request.auth.token.firebase.sign_in_provider = "password";
  f.request.auth.token.auth_time -= 301;
  await assert.rejects(f.run(f.request), { code: "failed-precondition" });
  f.request.auth.token.auth_time += 302;
  await assert.rejects(f.run(f.request), { code: "failed-precondition" });
  f.request.auth.token.auth_time--;
  f.request.data.expectedUid = "bob";
  await assert.rejects(f.run(f.request), { code: "failed-precondition" });
  f.request.data.expectedUid = "alice";
  f.setFailure("verify");
  await assert.rejects(f.run(f.request), { code: "unauthenticated" });
  assert.equal(f.events.some(event => event[0] === "lock"), false);
});

test("deletes only the authenticated player's account-linked current and legacy data before authentication", async () => {
  const f = fixture();
  assert.deepEqual(await f.run(f.request), { deleted: true });
  assert.deepEqual(f.events[0], ["verify", "token", true]);
  assert.equal(f.events[1][0], "lock");
  assert.equal("expiresAt" in f.events[1][2], false);
  assert.deepEqual(f.events.filter(event => event[0] === "batch").map(event => event[1].length), [300, 1, 1]);
  const deleted = f.events.filter(event => event[0] === "batch").flatMap(event => event[1]);
  assert.ok(deleted.every(ref => ref.endsWith("/entries/alice")));
  assert.ok(deleted.some(ref => ref.startsWith("leaderboards/")));
  assert.deepEqual(f.events.slice(-4, -1), [
    ["recursiveDelete", "players/alice"], ["deleteModeration", "alice"], ["deleteUser", "alice"]
  ]);
  assert.equal(f.events.at(-1)[2].expiresAt.toMillis(), 1800000000000 + 7 * 24 * 60 * 60 * 1000);
});

test("partial failure preserves the account and lock, and a retry is safe", async () => {
  const f = fixture();
  f.setFailure("recursive");
  await assert.rejects(f.run(f.request), { code: "internal" });
  assert.equal(f.events.some(event => event[0] === "deleteUser"), false);
  assert.deepEqual(f.events.at(-1), ["updateLock", "alice", {
    expiresAt: "delete-field", leaseUntil: "delete-field", operationId: "delete-field"
  }]);
  f.setFailure("");
  assert.deepEqual(await f.run(f.request), { deleted: true });
  assert.equal(f.events.at(-2)[0], "deleteUser");
  assert.equal(f.events.at(-1)[0], "updateLock");
});

test("confirmed deletion after an authentication response failure retains the expiring lock", async () => {
  const f = fixture();
  f.setFailure("authMissing");
  assert.deepEqual(await f.run(f.request), { deleted: true });
  assert.equal(f.events.at(-1)[2].expiresAt.toMillis(), 1800000000000 + 7 * 24 * 60 * 60 * 1000);
});

test("an unconfirmed authentication deletion keeps the lock without an expiration", async () => {
  const f = fixture();
  f.setFailure("auth");
  await assert.rejects(f.run(f.request), { code: "internal" });
  assert.equal(f.events.at(-1)[0], "updateLock");
  assert.equal(f.events.at(-1)[2].expiresAt, "delete-field");
});

test("overlapping deletions for the same account do not run concurrently", async () => {
  const f = fixture();
  let release;
  f.setRecursiveWait(new Promise(resolve => { release = resolve; }));
  const first = f.run(f.request);
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(f.run(f.request), { code: "aborted" });
  release();
  assert.deepEqual(await first, { deleted: true });
  assert.equal(f.events.filter(event => event[0] === "deleteUser").length, 1);
});
