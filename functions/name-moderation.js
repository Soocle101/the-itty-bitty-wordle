"use strict";

const OWNER_UID = "LOmSHmx5p7bj4vAA0fzedGX1O6C2";
const BLOCKED = [
  "fuck", "shit", "bitch", "cunt", "dick", "cock", "pussy", "whore",
  "nigger", "nigga", "faggot", "retard", "kike", "spic", "chink"
];
const BLOCKED_WHOLE = new Set(["ass", "tit", "tits", "slut", "porn", "nazi"]);

function normalize(value, collapse = true) {
  const result = value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[013457@$!]/g, character => ({
      "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t",
      "@": "a", "$": "s", "!": "i"
    })[character])
    .replace(/[^a-z]/g, "");
  return collapse ? result.replace(/(.)\1+/g, "$1") : result;
}

const blocked = BLOCKED.map(word => normalize(word));
const blockedWhole = new Set([...BLOCKED_WHOLE].map(word => normalize(word, false)));

function validateName(value) {
  if (typeof value !== "string") return null;
  const name = value.trim();
  if (!name || name.length > 20 || !/^[\p{L}\p{N} _.\-]+$/u.test(name)) return null;
  const words = name.split(/[ _.\-]+/).filter(Boolean).map(word => normalize(word, false));
  const joined = normalize(name);
  if (blocked.some(word => joined.includes(word)) ||
      words.some(word => blockedWhole.has(word)) || blockedWhole.has(normalize(name, false))) return null;
  return name;
}

function authenticatedUid(request, HttpsError) {
  const uid = request.auth?.uid;
  const provider = request.auth?.token?.firebase?.sign_in_provider;
  if (!uid || uid.includes("/") || !["password", "google.com"].includes(provider)) {
    throw new HttpsError("unauthenticated", "Sign in to an account first.");
  }
  return uid;
}

function createApproveDisplayName({ db, HttpsError }) {
  return async request => {
    const uid = authenticatedUid(request, HttpsError);
    if (request.data?.expectedUid !== uid) {
      throw new HttpsError("failed-precondition", "The signed-in account changed.");
    }
    const name = validateName(request.data?.name);
    if (!name) {
      throw new HttpsError("invalid-argument", "Choose another name using letters, numbers, spaces, dots, dashes, or underscores.");
    }
    const approved = db.doc(`moderatedNames/${uid}`);
    const profile = db.doc(`players/${uid}/profile/settings`);
    const lock = db.doc(`accountDeletionLocks/${uid}`);
    await db.runTransaction(async transaction => {
      const [current, deletion] = await Promise.all([transaction.get(approved), transaction.get(lock)]);
      if (deletion.exists) throw new HttpsError("failed-precondition", "Account deletion is in progress.");
      const blockedName = current.exists ? current.data().blockedName : null;
      const normalizedBlocked = blockedName && normalize(blockedName);
      if (blockedName && (
        blockedName.normalize("NFKC").toLowerCase() === name.normalize("NFKC").toLowerCase() ||
        (normalizedBlocked && normalizedBlocked === normalize(name))
      )) {
        throw new HttpsError("invalid-argument", "This name was removed by a moderator. Choose another name.");
      }
      transaction.set(approved, { name, ...(blockedName ? { blockedName } : {}) });
      transaction.set(profile, { displayName: name }, { merge: true });
    });
    return { name };
  };
}

function createHideLeaderboardName({ db, HttpsError }) {
  return async request => {
    const owner = authenticatedUid(request, HttpsError);
    if (owner !== OWNER_UID) throw new HttpsError("permission-denied", "Only the owner can moderate names.");
    const { date, uid } = request.data || {};
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        typeof uid !== "string" || !uid || uid.includes("/") || uid.length > 128) {
      throw new HttpsError("invalid-argument", "Invalid leaderboard entry.");
    }
    const ref = db.doc(`dailyLeaderboard/${date}/entries/${uid}`);
    const approval = db.doc(`moderatedNames/${uid}`);
    const lock = db.doc(`accountDeletionLocks/${uid}`);
    await db.runTransaction(async transaction => {
      const [entry, deletion] = await Promise.all([transaction.get(ref), transaction.get(lock)]);
      if (!entry.exists) throw new HttpsError("not-found", "The leaderboard entry no longer exists.");
      const oldName = entry.data().name;
      transaction.update(ref, { name: "Player" });
      if (!deletion.exists && typeof oldName === "string" && oldName) {
        transaction.set(approval, { blockedName: oldName });
      }
    });
    return { hidden: true };
  };
}

module.exports = { validateName, createApproveDisplayName, createHideLeaderboardName };
