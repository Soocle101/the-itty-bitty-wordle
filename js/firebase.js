
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  onIdTokenChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  GoogleAuthProvider,
  linkWithPopup,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  updateProfile,
  linkWithRedirect,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  getDocFromServer,
  deleteDoc,
  onSnapshot,
  collection,
  getDocs,
  getDocsFromServer,
  query,
  limit,
  writeBatch,
  runTransaction,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyD0bM6IxtA4s-9NkhVfGbUCW9GpkCRELqM",
  authDomain: "the-itty-bitty-wordle.firebaseapp.com",
  projectId: "the-itty-bitty-wordle",
  storageBucket: "the-itty-bitty-wordle.firebasestorage.app",
  messagingSenderId: "1040007427206",
  appId: "1:1040007427206:web:32e75fcdb8ed3966af8d07",
  measurementId: "G-0WDWS95K2C"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const firebaseAvailable = true;

const PLAYER_NAME_KEY = "dc_player_name_v1";
const PLAYER_ID_KEY = "dc_player_id_v1";
const MAINTENANCE_DOC = () => doc(db, "config", "maintenance");
const LOCAL_MAINT_KEY = "dc_local_maintenance";
const MAINTENANCE_OWNER_UID = "LOmSHmx5p7bj4vAA0fzedGX1O6C2";
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

function normalizePlayerName(value, collapse = true) {
  const normalized = value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[013457@$!]/g, character => ({
      "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t",
      "@": "a", "$": "s", "!": "i"
    })[character])
    .replace(/[^a-z]/g, "");
  return collapse ? normalized.replace(/(.)\1+/g, "$1") : normalized;
}

const blockedNameParts = [
  "fuck", "shit", "bitch", "dick", "cock", "pussy", "whore",
  "nigger", "nigga", "faggot", "retard", "kike", "spic", "chink"
].map(word => normalizePlayerName(word));
const blockedWholeNames = ["ass", "cunt", "tit", "tits", "slut", "porn", "nazi"]
  .map(word => normalizePlayerName(word, false));

function isAppropriatePlayerName(value) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 20) return false;
  const joined = normalizePlayerName(value);
  const parts = value.split(/[^a-zA-Z0-9@$!]+/).filter(Boolean).map(word => normalizePlayerName(word, false));
  return !blockedNameParts.some(word => joined.includes(word)) &&
    !blockedWholeNames.includes(normalizePlayerName(value, false)) && !parts.some(word => blockedWholeNames.includes(word));
}

function safePlayerName(name) {
  return isAppropriatePlayerName(name) ? name.trim() : "Anonymous";
}

function getClientId() {
  if (auth.currentUser) return auth.currentUser.uid;
  try {
    let id = localStorage.getItem(PLAYER_ID_KEY);
    if (!id) {
      id = auth.currentUser?.uid || `player_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(PLAYER_ID_KEY, id);
    }
    return id;
  } catch (_) {
    return auth.currentUser?.uid || "guest_local";
  }
}

export function isMaintenanceOwner(user = auth.currentUser) {
  return Boolean(user && !user.isAnonymous && user.uid === MAINTENANCE_OWNER_UID);
}

export function getPlayerLabel(user = auth.currentUser) {
  if (!user) return getPlayerName();
  if (user.displayName?.trim()) return user.displayName.trim();
  if (user.email) return user.email.split("@")[0];
  return "Guest";
}

export function getPlayerName() {
  try {
    const saved = (localStorage.getItem(PLAYER_NAME_KEY) || "").trim();
    return safePlayerName(saved);
  } catch (_) {
    return "Anonymous";
  }
}

export function setPlayerName(name) {
  const clean = safePlayerName(String(name || "").trim().slice(0, 20));
  try {
    localStorage.setItem(PLAYER_NAME_KEY, clean);
  } catch (_) {}
  return clean;
}

let unsupportedSignOut;

function isSupportedUser(user) {
  return Boolean(user && !user.isAnonymous && user.providerData?.some(
    provider => provider.providerId === "password" || provider.providerId === "google.com"
  ));
}

function clearUnsupportedSession() {
  if (!unsupportedSignOut) {
    unsupportedSignOut = signOut(auth).finally(() => { unsupportedSignOut = null; });
  }
  return unsupportedSignOut;
}

export function subscribeAuthState(callback) {
  return onIdTokenChanged(auth, user => {
    if (user && !isSupportedUser(user)) {
      clearUnsupportedSession().catch(error => console.error("Could not sign out the unsupported session:", error));
      callback(null);
    } else {
      callback(user);
    }
  });
}

export async function getAccountDeletionStatus() {
  const user = auth.currentUser;
  if (!user || user.isAnonymous) throw new Error("Sign in to an account first.");
  const snapshot = await getDocFromServer(doc(db, "config", "accountDeletion"));
  if (auth.currentUser?.uid !== user.uid) throw new Error("The signed-in account changed.");
  return snapshot.exists() && snapshot.data().enabled === true;
}

export async function deleteOwnAccount(provider, password, expectedUid) {
  const user = auth.currentUser;
  if (!user || user.isAnonymous || user.uid !== expectedUid) throw new Error("Sign in to the same account first.");
  if (provider === "password") {
    if (!user.email || !password) throw new Error("Enter your account password.");
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
  } else if (provider === "google") {
    await reauthenticateWithPopup(user, googleProvider);
  } else {
    throw new Error("Choose an available sign-in method.");
  }
  if (auth.currentUser?.uid !== expectedUid) throw new Error("The signed-in account changed.");
  const { getFunctions, httpsCallable } = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js");
  if (auth.currentUser?.uid !== expectedUid) throw new Error("The signed-in account changed.");
  await user.getIdToken(true);
  if (auth.currentUser?.uid !== expectedUid) throw new Error("The signed-in account changed.");
  const call = httpsCallable(getFunctions(app, "us-central1"), "deleteAccount", { timeout: 570000 });
  const result = await call({ expectedUid });
  if (result.data?.deleted !== true) throw new Error("Account deletion could not be confirmed.");
}

export async function signOutDeletedAccount(expectedUid) {
  if (auth.currentUser?.uid === expectedUid) await signOut(auth);
}

export async function getAccountDisplayName(user) {
  if (!user || user.isAnonymous) throw new Error("A signed-in account is required.");
  const snapshot = await getDoc(doc(db, "players", user.uid, "profile", "settings"));
  if (!snapshot.exists()) return null;
  const name = snapshot.data().displayName;
  if (typeof name !== "string" || !name.trim() || name.trim().length > 20) {
    throw new Error("The saved display name is invalid.");
  }
  if (!isAppropriatePlayerName(name)) {
    throw Object.assign(new Error("Choose a different display name."), { code: "display-name/inappropriate" });
  }
  return name.trim();
}

export async function updateAccountDisplayName(name) {
  const user = auth.currentUser;
  const clean = String(name || "").trim();
  if (!user || user.isAnonymous) throw new Error("A signed-in account is required.");
  if (!clean || clean.length > 20) throw new Error("Choose a name of up to 20 characters.");
  if (!isAppropriatePlayerName(clean)) {
    throw Object.assign(new Error("Choose a different display name."), { code: "display-name/inappropriate" });
  }
  await updateProfile(user, { displayName: clean });
  if (auth.currentUser?.uid !== user.uid) throw new Error("The signed-in account changed.");
  await setDoc(doc(db, "players", user.uid, "profile", "settings"), { displayName: clean }, { merge: true });
}

function progressRef(uid, dateStr) {
  if (!auth.currentUser || auth.currentUser.isAnonymous || auth.currentUser.uid !== uid) {
    throw new Error("Sign in to the same account to use cloud backups.");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) throw new Error("Invalid edition date.");
  return doc(db, "players", uid, "progress", dateStr);
}

export async function readProgressBackup(uid, dateStr) {
  const snapshot = await getDocFromServer(progressRef(uid, dateStr));
  progressRef(uid, dateStr);
  if (!snapshot.exists()) return null;
  const data = snapshot.data();
  if (data.version !== 1 || typeof data.revision !== "string" || !data.revision) {
    throw new Error("The cloud backup has an unsupported format.");
  }
  return data;
}

export async function writeProgressBackup(uid, dateStr, saves, expectedRevision) {
  const ref = progressRef(uid, dateStr);
  const revision = crypto.randomUUID();
  await runTransaction(db, async transaction => {
    progressRef(uid, dateStr);
    const snapshot = await transaction.get(ref);
    progressRef(uid, dateStr);
    const currentRevision = snapshot.exists() ? snapshot.data().revision : null;
    if (currentRevision !== expectedRevision) {
      throw new Error("The cloud backup changed. Review it and try again.");
    }
    transaction.set(ref, { version: 1, revision, saves, updatedAt: serverTimestamp() });
  });
  return revision;
}

export async function deleteProgressBackup(uid, dateStr, expectedRevision) {
  const ref = progressRef(uid, dateStr);
  await runTransaction(db, async transaction => {
    progressRef(uid, dateStr);
    const snapshot = await transaction.get(ref);
    progressRef(uid, dateStr);
    if (!snapshot.exists() || snapshot.data().revision !== expectedRevision) {
      throw new Error("The cloud backup changed. Review it and try again.");
    }
    transaction.delete(ref);
  });
}

export async function resetProgressBackup(uid, dateStr, expectedRevision) {
  const ref = progressRef(uid, dateStr);
  await runTransaction(db, async transaction => {
    progressRef(uid, dateStr);
    const snapshot = await transaction.get(ref);
    progressRef(uid, dateStr);
    const revision = snapshot.exists() ? snapshot.data().revision : null;
    if (revision !== expectedRevision) throw new Error("The cloud backup changed. Try again.");
    if (snapshot.exists()) transaction.delete(ref);
  });
}

export async function signInEmail(email, password) {
  await waitForInitialAuth();
  const cleanEmail = String(email || "").trim();
  const user = (await signInWithEmailAndPassword(auth, cleanEmail, password)).user;
  if (user && !isUserEmailVerified(user)) {
    try { await sendEmailVerification(user); } catch (_) {}
  }
  return user;
}

export function isUserEmailVerified(user = auth.currentUser) {
  if (!user) return false;
  if (user.providerData?.some(provider => provider.providerId === "google.com")) return true;
  return user.emailVerified !== false;
}

export async function resendVerificationEmail() {
  await waitForInitialAuth();
  const user = auth.currentUser;
  if (!user || user.isAnonymous) throw new Error("Sign in to your account first.");
  if (isUserEmailVerified(user)) return false;
  await sendEmailVerification(user);
  return true;
}

export async function signUpEmail(email, password, displayName = "") {
  await waitForInitialAuth();
  const cleanEmail = String(email || "").trim();
  const name = String(displayName || "").trim().slice(0, 20);
  if (name && !isAppropriatePlayerName(name)) {
    throw Object.assign(new Error("Choose a different display name."), { code: "display-name/inappropriate" });
  }
  const user = (await createUserWithEmailAndPassword(auth, cleanEmail, password)).user;
  if (name) await updateProfile(user, { displayName: name });
  await sendEmailVerification(user);
  return user;
}

export async function linkGoogleAccount() {
  await waitForInitialAuth();
  const user = auth.currentUser;
  if (!user || user.isAnonymous) throw new Error("Sign in to your existing account before linking Google.");
  try {
    return (await linkWithPopup(user, googleProvider)).user;
  } catch (error) {
    if (error?.code === "auth/popup-blocked" || error?.code === "auth/operation-not-supported-in-this-environment") {
      await linkWithRedirect(user, googleProvider);
      return;
    }
    throw error;
  }
}

export async function signInGoogle() {
  await waitForInitialAuth();
  try {
    return (await signInWithPopup(auth, googleProvider)).user;
  } catch (error) {
    if (error?.code === "auth/popup-blocked" || error?.code === "auth/operation-not-supported-in-this-environment") {
      await signInWithRedirect(auth, googleProvider);
      return;
    }
    throw error;
  }
}

export async function finishGoogleRedirect() {
  return (await getRedirectResult(auth))?.user || null;
}

export async function signOutAccount() {
  await waitForInitialAuth();
  await signOut(auth);
}

function scoreResultsLocal(gameResults = {}, multiplier = 1.0, options = {}) {
  const isEvil = options?.mode === "evil";
  let base = 0;
  if (isEvil) {
    if (gameResults.wordsmith?.solved) base += Math.max(75, 175 - gameResults.wordsmith.guesses * 12);
    if (gameResults.links?.solved) base += Math.max(75, 165 - gameResults.links.mistakes * 18);
    if (gameResults.mini?.solved) base += Math.max(75, 175 - Math.floor(gameResults.mini.seconds / 4));
    if (gameResults.midi?.solved) base += Math.max(100, 225 - Math.floor(gameResults.midi.seconds / 8));
    if (gameResults.daily?.solved) base += Math.max(125, 325 - Math.floor(gameResults.daily.seconds / 12));
    if (gameResults.atlas?.solved) base += Math.max(75, 175 - gameResults.atlas.guesses * 8);
    const allSix = ["wordsmith", "links", "mini", "midi", "daily", "atlas"].every(k => gameResults[k]?.solved);
    if (allSix) base += 150;
  } else {
    if (gameResults.wordsmith?.solved) base += Math.max(50, 160 - gameResults.wordsmith.guesses * 15);
    if (gameResults.links?.solved) base += Math.max(60, 150 - gameResults.links.mistakes * 20);
    if (gameResults.mini?.solved) base += Math.max(50, 150 - Math.floor(gameResults.mini.seconds / 3));
    if (gameResults.midi?.solved) base += Math.max(75, 200 - Math.floor(gameResults.midi.seconds / 6));
    if (gameResults.daily?.solved) base += Math.max(100, 300 - Math.floor(gameResults.daily.seconds / 10));
    if (gameResults.atlas?.solved) base += Math.max(50, 160 - gameResults.atlas.guesses * 12);
  }
  return Math.round(base * (Number(multiplier) || 1.0));
}

function leaderboardCollectionName(mode = "normal") {
  return mode === "evil" ? "evilLeaderboard" : "dailyLeaderboard";
}

function localLbKey(dateStr, mode = "normal") {
  return mode === "evil" ? `dc_evil_lb_cache_${dateStr}` : `dc_lb_cache_${dateStr}`;
}

function readLocalLeaderboard(dateStr, mode = "normal") {
  try {
    const map = JSON.parse(localStorage.getItem(localLbKey(dateStr, mode)) || "{}");
    return Object.entries(map).map(([id, entry]) => ({ ...entry, id: entry.id || id }));
  } catch (_) {
    return [];
  }
}

function writeLocalLeaderboardEntry(dateStr, entry, mode = "normal") {
  try {
    const key = localLbKey(dateStr, mode);
    const map = JSON.parse(localStorage.getItem(key) || "{}");
    map[entry.id || getClientId()] = entry;
    localStorage.setItem(key, JSON.stringify(map));
  } catch (_) {}
}

async function waitForInitialAuth() {
  await auth.authStateReady();
  if (unsupportedSignOut) await unsupportedSignOut;
  else if (auth.currentUser && !isSupportedUser(auth.currentUser)) await clearUnsupportedSession();
}

async function requireAccount() {
  await waitForInitialAuth();
  if (!isSupportedUser(auth.currentUser)) throw new Error("Sign in to an account first.");
  const isGoogle = Boolean(auth.currentUser?.providerData?.some(provider => provider.providerId === "google.com"));
  if (!isGoogle && auth.currentUser?.emailVerified === false) {
    throw new Error("Verify your email address first. Check your inbox or resend the verification email.");
  }
  return auth.currentUser;
}

export async function syncScoreToLeaderboard(dateStr, gameResults = {}, multiplier = 1.0, options = {}) {
  if (!dateStr || !Object.keys(gameResults).length) return false;
  const mode = options?.mode === "evil" ? "evil" : "normal";
  const startingUser = auth.currentUser;
  await requireAccount();
  if (startingUser && auth.currentUser?.uid !== startingUser.uid) {
    throw new Error("Account changed before the score could be submitted.");
  }
  if (!startingUser && auth.currentUser && !auth.currentUser.isAnonymous) {
    throw new Error("Account changed before the score could be submitted.");
  }
  const id = getClientId();
  const name = getPlayerName();
  const mult = Number(multiplier) || 1.0;
  const totalScore = scoreResultsLocal(gameResults, mult, { mode });

  const entry = {
    id,
    uid: id,
    name,
    totalScore,
    multiplier: mult,
    ...(mode === "evil" ? {
      mode: "evil",
      mercyMode: Boolean(options?.mercyMode),
      dnf: Boolean(options?.dnf),
      gaslit: Boolean(options?.gaslit)
    } : {}),
    ...gameResults,
    updatedAt: Date.now()
  };
  const uid = auth.currentUser?.uid;
  writeLocalLeaderboardEntry(dateStr, entry, mode);

  try {
    if (!uid) throw new Error("Firebase authentication is unavailable.");
    const ref = doc(db, leaderboardCollectionName(mode), dateStr, "entries", id);
    const saved = await runTransaction(db, async transaction => {
      if (auth.currentUser?.uid !== uid) throw new Error("Account changed during score submission.");
      const snapshot = await transaction.get(ref);
      const previous = snapshot.exists() ? snapshot.data() : {};
      const combined = {};
      for (const game of ["wordsmith", "links", "mini", "midi", "daily", "atlas"]) {
        const old = previous[game];
        const current = gameResults[game];
        if (old?.solved) {
          const sameResult = current?.solved && ["guesses", "mistakes", "seconds"]
            .every(key => (old[key] ?? null) === (current[key] ?? null));
          combined[game] = sameResult && !old.share && current.share
            ? { ...old, share: current.share }
            : old;
        } else if (!current && old) combined[game] = old;
        else if (current) combined[game] = current;
      }
      const merged = { ...entry, ...combined, totalScore: scoreResultsLocal(combined, mult, { mode }) };
      transaction.set(ref, { ...merged, serverUpdatedAt: serverTimestamp() }, { merge: true });
      return merged;
    });
    writeLocalLeaderboardEntry(dateStr, saved, mode);
    return true;
  } catch (err) {
    console.warn("Firestore leaderboard sync fallback:", err);
    return false;
  }
}

export async function fetchLeaderboard(dateStr, mode = "normal") {
  if (!dateStr) return { rows: [] };
  const resolvedMode = mode === "evil" ? "evil" : "normal";
  const localRows = readLocalLeaderboard(dateStr, resolvedMode);
  const byId = new Map();
  localRows.forEach(r => byId.set(r.uid || r.id, { ...r, name: safePlayerName(r.name), localOnly: true }));

  let cloudAvailable = false;
  try {
    await requireAccount();
    const snap = await getDocsFromServer(collection(db, leaderboardCollectionName(resolvedMode), dateStr, "entries"));
    cloudAvailable = true;
    snap.forEach(d => {
      const data = d.data();
      const key = data.uid || d.id;
      const existing = byId.get(key);
      if (existing && !existing.localOnly && d.id !== key &&
          (existing.id === key || existing.id < d.id)) return;
      byId.set(key, { ...data, id: d.id, name: safePlayerName(data.name), localOnly: false });
    });
  } catch (err) {
    console.warn("Firestore leaderboard read fallback:", err);
  }

  const rows = [...byId.values()].sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0));
  return { rows, cloudAvailable };
}

export async function checkCloudConnection() {
  await getDocFromServer(MAINTENANCE_DOC());
}

function requireLeaderboardOwner(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) throw new Error("Invalid edition date.");
  if (!isMaintenanceOwner()) {
    throw Object.assign(new Error("Only the owner can delete leaderboard entries."), { code: "permission-denied" });
  }
}

export async function listLeaderboardEntries(dateStr, mode = "normal") {
  requireLeaderboardOwner(dateStr);
  const resolvedMode = mode === "evil" ? "evil" : "normal";
  const snapshot = await getDocsFromServer(collection(db, leaderboardCollectionName(resolvedMode), dateStr, "entries"));
  const entries = [];
  snapshot.forEach(entry => {
    const data = entry.data();
    entries.push({ id: entry.id, name: data.name || "Anonymous", totalScore: data.totalScore });
  });
  return entries;
}

export async function deleteLeaderboardEntry(dateStr, uid, mode = "normal") {
  requireLeaderboardOwner(dateStr);
  const resolvedMode = mode === "evil" ? "evil" : "normal";
  if (typeof uid !== "string" || !uid || uid.includes("/")) throw new Error("Invalid player ID.");
  await deleteDoc(doc(db, leaderboardCollectionName(resolvedMode), dateStr, "entries", uid));
  const key = localLbKey(dateStr, resolvedMode);
  const raw = localStorage.getItem(key);
  if (raw) {
    const cached = JSON.parse(raw);
    delete cached[uid];
    localStorage.setItem(key, JSON.stringify(cached));
  }
}

export async function clearLeaderboardEntries(dateStr, mode = "normal") {
  requireLeaderboardOwner(dateStr);
  const resolvedMode = mode === "evil" ? "evil" : "normal";
  const entries = collection(db, leaderboardCollectionName(resolvedMode), dateStr, "entries");
  let deleted = 0;
  while (true) {
    const snapshot = await getDocsFromServer(query(entries, limit(400)));
    if (snapshot.empty) break;
    const batch = writeBatch(db);
    snapshot.forEach(entry => batch.delete(entry.ref));
    await batch.commit();
    deleted += snapshot.size;
  }
  localStorage.removeItem(localLbKey(dateStr, resolvedMode));
  return deleted;
}

export async function getMaintenanceStatus() {
  try {
    const snap = await getDoc(MAINTENANCE_DOC());
    if (snap.exists()) return snap.data();
  } catch (err) {
    console.warn("Maintenance read fallback:", err);
  }
  try {
    return JSON.parse(localStorage.getItem(LOCAL_MAINT_KEY) || "null") || { enabled: false, message: "" };
  } catch (_) {
    return { enabled: false, message: "" };
  }
}

export function subscribeMaintenanceStatus(callback) {
  return onSnapshot(
    MAINTENANCE_DOC(),
    (snap) => {
      const data = snap.exists() ? snap.data() : { enabled: false, message: "" };
      try {
        localStorage.setItem(LOCAL_MAINT_KEY, JSON.stringify(data));
      } catch (_) {}
      if (typeof callback === "function") callback(data);
    },
    (err) => {
      console.warn("Maintenance listener fallback:", err);
    }
  );
}

export async function setMaintenanceMode(enabled, message = "We're tuning up puzzles and systems. Back shortly!") {
  await waitForInitialAuth();
  if (!isMaintenanceOwner()) {
    throw Object.assign(new Error("Only the owner account can change maintenance mode."), {
      code: "owner-required"
    });
  }
  const payload = {
    enabled: Boolean(enabled),
    message: String(message || "").trim() || "We're tuning up puzzles and systems. Back shortly!",
    updatedBy: auth.currentUser.uid,
    updatedAt: serverTimestamp()
  };
  await setDoc(MAINTENANCE_DOC(), payload, { merge: true });
  try {
    localStorage.setItem(LOCAL_MAINT_KEY, JSON.stringify({
      enabled: payload.enabled,
      message: payload.message
    }));
  } catch (_) {}
  return payload;
}