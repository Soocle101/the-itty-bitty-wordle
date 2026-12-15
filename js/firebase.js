import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAnalytics, isSupported } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-analytics.js";
import {
  getAuth,
  onAuthStateChanged,
  signInAnonymously,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  GoogleAuthProvider,
  signInWithPopup,
  linkWithPopup,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  onSnapshot,
  collection,
  getDocs,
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
export let analytics = null;

isSupported()
  .then((ok) => {
    if (ok) analytics = getAnalytics(app);
  })
  .catch(() => {});

const googleProvider = new GoogleAuthProvider();
const MAINTENANCE_DOC = () => doc(db, "config", "maintenance");
const LOCAL_MAINT_KEY = "dc_local_maintenance";

export function getPlayerLabel(user = auth.currentUser) {
  if (!user) return "Guest";
  if (user.displayName) return user.displayName;
  if (user.email) return user.email.split("@")[0];
  return `Anon-${user.uid.slice(0, 5)}`;
}

export function initAuthSession(onChange) {
  return new Promise((resolve) => {
    let settled = false;
    onAuthStateChanged(auth, async (user) => {
      if (user) {
        if (typeof onChange === "function") onChange(user);
        if (!settled) {
          settled = true;
          resolve(user);
        }
        return;
      }
      try {
        const cred = await signInAnonymously(auth);
        if (typeof onChange === "function") onChange(cred.user);
        if (!settled) {
          settled = true;
          resolve(cred.user);
        }
      } catch (err) {
        console.warn("Anonymous auth fallback:", err);
        if (typeof onChange === "function") onChange(null);
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }
    });
  });
}

export async function signInEmail(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function signUpEmail(email, password, displayName = "") {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (displayName.trim()) {
    await updateProfile(cred.user, { displayName: displayName.trim() });
  }
  return cred.user;
}

export async function signInGoogle(upgradeAnonymous = false) {
  const current = auth.currentUser;
  if (upgradeAnonymous && current && current.isAnonymous) {
    try {
      const linked = await linkWithPopup(current, googleProvider);
      return linked.user;
    } catch (err) {
      if (err?.code !== "auth/credential-already-in-use" && err?.code !== "auth/email-already-in-use") {
        throw err;
      }
    }
  }
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function switchToAnonymous() {
  await signOut(auth);
  const cred = await signInAnonymously(auth);
  return cred.user;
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
  if (!auth.currentUser) {
    getMaintenanceStatus().then(callback);
    return () => {};
  }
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
  const payload = {
    enabled: Boolean(enabled),
    message: String(message || "").trim() || "We're tuning up puzzles and systems. Back shortly!",
    updatedBy: auth.currentUser?.uid || "admin",
    updatedAt: serverTimestamp()
  };
  try {
    localStorage.setItem(LOCAL_MAINT_KEY, JSON.stringify(payload));
  } catch (_) {}
  await setDoc(MAINTENANCE_DOC(), payload, { merge: true });
  return payload;
}

export async function saveGameResultToCloud(dateStr, gameKey, resultObj) {
  const user = auth.currentUser;
  if (!user || !dateStr || !gameKey) return;

  const label = getPlayerLabel(user);
  const playerDayRef = doc(db, "players", user.uid, "days", dateStr);
  await setDoc(
    playerDayRef,
    {
      uid: user.uid,
      isAnonymous: Boolean(user.isAnonymous),
      displayName: label,
      [gameKey]: resultObj,
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );

  const lbEntryRef = doc(db, "dailyLeaderboard", dateStr, "entries", user.uid);
  await setDoc(
    lbEntryRef,
    {
      uid: user.uid,
      isAnonymous: Boolean(user.isAnonymous),
      displayName: label,
      [gameKey]: {
        solved: Boolean(resultObj?.solved),
        guesses: resultObj?.guesses ?? null,
        mistakes: resultObj?.mistakes ?? null
      },
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );
}

export async function loadCloudDayResults(dateStr) {
  const user = auth.currentUser;
  if (!user || !dateStr) return null;
  const snap = await getDoc(doc(db, "players", user.uid, "days", dateStr));
  return snap.exists() ? snap.data() : null;
}

export async function fetchDailyLeaderboard(dateStr) {
  if (!dateStr) return [];
  const snap = await getDocs(collection(db, "dailyLeaderboard", dateStr, "entries"));
  return snap.docs.map(d => d.data());
}
