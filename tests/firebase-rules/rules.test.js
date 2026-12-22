"use strict";

const { test, after } = require("node:test");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { initializeTestEnvironment, assertFails, assertSucceeds } = require("@firebase/rules-unit-testing");
const { doc, getDoc, setDoc } = require("firebase/firestore");

let environment;
after(async () => { if (environment) await environment.cleanup(); });

test("deletion locks block own writes without exposing locks or changing other profiles", async () => {
  environment = await initializeTestEnvironment({
    projectId: "demo-itty-bitty",
    firestore: { rules: readFileSync(path.join(__dirname, "../../firestore.rules"), "utf8") }
  });
  const signedIn = uid => environment.authenticatedContext(uid, {
    email_verified: true,
    firebase: { sign_in_provider: "password" }
  }).firestore();
  const unverified = environment.authenticatedContext("unverified-user", {
    email_verified: false,
    firebase: { sign_in_provider: "password" }
  }).firestore();
  const alice = signedIn("alice");
  const bob = signedIn("bob");
  const owner = signedIn("LOmSHmx5p7bj4vAA0fzedGX1O6C2");
  const guest = environment.authenticatedContext("guest", {
    firebase: { sign_in_provider: "anonymous" }
  }).firestore();
  const google = environment.authenticatedContext("google-user", {
    firebase: { sign_in_provider: "google.com" }
  }).firestore();
  const unsupported = environment.authenticatedContext("other-user", {
    firebase: { sign_in_provider: "github.com" }
  }).firestore();
  const profile = db => doc(db, "players/alice/profile/settings");
  const score = db => doc(db, "dailyLeaderboard/2026-12-15/entries/alice");
  const entry = { id: "alice", uid: "alice", name: "Alice", totalScore: 100, multiplier: 1 };
  await assertSucceeds(setDoc(profile(alice), { displayName: "Alice" }));
  await assertFails(setDoc(profile(alice), { displayName: "" }));
  await assertFails(setDoc(profile(alice), { displayName: "A".repeat(21) }));
  await assertFails(setDoc(profile(alice), { displayName: 123 }));
  await assertSucceeds(setDoc(score(alice), entry));
  await assertSucceeds(setDoc(doc(google, "players/google-user/profile/settings"), { displayName: "Google" }));
  await assertFails(setDoc(doc(unverified, "players/unverified-user/profile/settings"), { displayName: "Unverified" }));
  await assertFails(setDoc(doc(unverified, "dailyLeaderboard/2026-12-15/entries/unverified-user"), {
    ...entry, id: "unverified-user", uid: "unverified-user"
  }));
  await assertFails(setDoc(doc(guest, "players/guest/profile/settings"), { displayName: "Guest" }));
  await assertFails(setDoc(doc(unsupported, "players/other-user/profile/settings"), { displayName: "Other" }));
  await assertFails(getDoc(doc(guest, "players/guest/profile/settings")));
  await assertFails(setDoc(doc(guest, "dailyLeaderboard/2026-12-15/entries/guest"), {
    ...entry, id: "guest", uid: "guest"
  }));
  await assertFails(getDoc(score(guest)));
  await assertFails(getDoc(score(unsupported)));
  await assertFails(setDoc(profile(bob), { displayName: "Other" }));
  await assertFails(getDoc(doc(alice, "accountDeletionLocks/alice")));
  await environment.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "accountDeletionLocks/alice"), { active: true });
    await setDoc(doc(context.firestore(), "config/accountDeletion"), { enabled: true });
  });
  await assertSucceeds(getDoc(profile(alice)));
  await assertFails(setDoc(profile(alice), { displayName: "Changed" }));
  await assertFails(setDoc(score(alice), entry));
  await assertSucceeds(setDoc(doc(bob, "players/bob/profile/settings"), { displayName: "Bob" }));
  await assertSucceeds(getDoc(doc(alice, "config/accountDeletion")));
  await assertFails(getDoc(doc(guest, "config/accountDeletion")));
  await assertFails(setDoc(doc(alice, "config/accountDeletion"), { enabled: false }));
  await assertFails(setDoc(doc(bob, "config/maintenance"), {
    enabled: true, message: "Testing", updatedBy: "bob"
  }));
  await assertSucceeds(setDoc(doc(owner, "config/maintenance"), {
    enabled: true, message: "Testing", updatedBy: "LOmSHmx5p7bj4vAA0fzedGX1O6C2"
  }));

  const evilScore = db => doc(db, "evilLeaderboard/2026-12-22/entries/alice");
  const evilEntry = {
    id: "alice", uid: "alice", name: "Alice", mode: "evil", mercyMode: false,
    dnf: false, gaslit: true, totalScore: 450, multiplier: 1.5
  };
  await assertSucceeds(setDoc(doc(bob, "evilLeaderboard/2026-12-22/entries/bob"), { ...evilEntry, id: "bob", uid: "bob", name: "Bob" }));
  await assertFails(setDoc(doc(bob, "evilLeaderboard/2026-12-22/entries/bob"), {
    id: "bob", uid: "bob", name: "Bob", mercyMode: false, totalScore: 100, multiplier: 1
  }));
  await assertFails(setDoc(doc(guest, "evilLeaderboard/2026-12-22/entries/guest"), {
    ...evilEntry, id: "guest", uid: "guest"
  }));
  await assertSucceeds(getDoc(doc(bob, "evilLeaderboard/2026-12-22/entries/bob")));
});
