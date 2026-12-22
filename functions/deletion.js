"use strict";

const { randomUUID } = require("node:crypto");
const RECENT_AUTH_SECONDS = 300;
const LOCK_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const LEASE_MS = 30 * 60 * 1000;
const BATCH_SIZE = 300;
const LEADERBOARD_COLLECTIONS = ["dailyLeaderboard", "leaderboards"];

function createAccountDeletion({ db, auth, HttpsError, timestamp, clock = Date.now, enabled }) {
  return async request => {
    const uid = request.auth?.uid;
    const token = request.auth?.token;
    const authTime = token?.auth_time;
    const nowSeconds = Math.floor(clock() / 1000);
    if (!uid || uid.includes("/") || token?.firebase?.sign_in_provider === "anonymous") {
      throw new HttpsError("unauthenticated", "Sign in to a non-guest account.");
    }
    if (request.data?.expectedUid !== uid) {
      throw new HttpsError("failed-precondition", "The signed-in account changed. Please try again.");
    }
    if (!Number.isInteger(authTime) || authTime > nowSeconds || nowSeconds - authTime > RECENT_AUTH_SECONDS) {
      throw new HttpsError("failed-precondition", "Sign in again before deleting your account.");
    }

    const authorization = request.rawRequest?.get("Authorization") || "";
    const match = /^Bearer (.+)$/i.exec(authorization);
    if (!match) throw new HttpsError("unauthenticated", "Sign in again before deleting your account.");
    try {
      const verified = await auth.verifyIdToken(match[1], true);
      if (verified.uid !== uid || verified.auth_time !== authTime) throw new Error("Identity changed.");
    } catch (error) {
      throw new HttpsError("unauthenticated", "Your session is no longer valid. Sign in again.");
    }
    if (!await enabled()) throw new HttpsError("failed-precondition", "Account deletion is not enabled.");

    const lock = db.collection("accountDeletionLocks").doc(uid);
    const operationId = randomUUID();
    await db.runTransaction(async transaction => {
      const current = await transaction.get(lock);
      const lease = current.exists ? current.data().leaseUntil : null;
      if (lease && lease.toMillis() > clock()) {
        throw new HttpsError("aborted", "Deletion is already in progress. Try again later.");
      }
      transaction.set(lock, {
        startedAt: timestamp.serverTimestamp(),
        leaseUntil: timestamp.fromMillis(clock() + LEASE_MS),
        operationId
      });
    });
    try {
      for (const name of LEADERBOARD_COLLECTIONS) {
        const editions = await db.collection(name).listDocuments();
        for (let offset = 0; offset < editions.length; offset += BATCH_SIZE) {
          const batch = db.batch();
          for (const edition of editions.slice(offset, offset + BATCH_SIZE)) {
            batch.delete(edition.collection("entries").doc(uid));
          }
          await batch.commit();
        }
      }
      await db.recursiveDelete(db.collection("players").doc(uid));
      await db.collection("moderatedNames").doc(uid).delete();
      try {
        await auth.deleteUser(uid);
      } catch (error) {
        let accountDeleted = false;
        try {
          await auth.getUser(uid);
        } catch (lookupError) {
          accountDeleted = lookupError?.code === "auth/user-not-found";
        }
        if (!accountDeleted) throw error;
      }
    } catch (error) {
      try {
        await db.runTransaction(async transaction => {
          const current = await transaction.get(lock);
          if (current.exists && current.data().operationId === operationId) {
            transaction.update(lock, {
              expiresAt: timestamp.delete(),
              leaseUntil: timestamp.delete(),
              operationId: timestamp.delete()
            });
          }
        });
      } catch (lockError) {
        console.error("Could not retain account deletion lock:", lockError?.code || lockError?.name);
      }
      console.error("Account deletion did not complete:", error?.code || error?.name);
      throw new HttpsError("internal", "Deletion did not finish. Sign in again and retry, or contact support.");
    }
    try {
      await db.runTransaction(async transaction => {
        const current = await transaction.get(lock);
        if (current.exists && current.data().operationId === operationId) {
          transaction.update(lock, {
            expiresAt: timestamp.fromMillis(clock() + LOCK_RETENTION_MS),
            leaseUntil: timestamp.delete(),
            operationId: timestamp.delete()
          });
        }
      });
    } catch (error) {
      console.error("Could not schedule deletion lock expiry:", error?.code || error?.name);
    }
    return { deleted: true };
  };
}

module.exports = { createAccountDeletion };
