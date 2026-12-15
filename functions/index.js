"use strict";

const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue, Timestamp } = require("firebase-admin/firestore");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { createAccountDeletion } = require("./deletion");

initializeApp();
exports.deleteAccount = onCall(
  { region: "us-central1", minInstances: 0, maxInstances: 1, concurrency: 1, timeoutSeconds: 540 },
  createAccountDeletion({
    db: getFirestore(),
    auth: getAuth(),
    HttpsError,
    timestamp: {
      serverTimestamp: FieldValue.serverTimestamp,
      delete: FieldValue.delete,
      fromMillis: Timestamp.fromMillis
    },
    enabled: async () => (await getFirestore().doc("config/accountDeletion").get()).data()?.enabled === true
  })
);
