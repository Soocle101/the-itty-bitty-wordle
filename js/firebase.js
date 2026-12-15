import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAnalytics, isSupported } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-analytics.js";
import {
  getAuth,
  onAuthStateChanged,
  signInAnonymously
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

const PLAYER_NAME_KEY = "dc_player_name_v1";
const PLAYER_ID_KEY = "dc_player_id_v1";
const MAINTENANCE_DOC = () => doc(db, "config", "maintenance");
const LOCAL_MAINT_KEY = "dc_local_maintenance";

function getClientId() {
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

export function getPlayerName() {
  try {
    const saved = (localStorage.getItem(PLAYER_NAME_KEY) || "").trim();
    return saved || "Anonymous";
  } catch (_) {
    return "Anonymous";
  }
}

export function setPlayerName(name) {
  const clean = String(name || "").trim().slice(0, 20) || "Anonymous";
  try {
    localStorage.setItem(PLAYER_NAME_KEY, clean);
  } catch (_) {}
  return clean;
}

function scoreResultsLocal(gameResults = {}, multiplier = 1.0) {
  let base = 0;
  if (gameResults.wordsmith?.solved) base += Math.max(50, 160 - gameResults.wordsmith.guesses * 15);
  if (gameResults.links?.solved) base += Math.max(60, 150 - gameResults.links.mistakes * 20);
  if (gameResults.mini?.solved) base += Math.max(50, 150 - Math.floor(gameResults.mini.seconds / 3));
  if (gameResults.midi?.solved) base += Math.max(75, 200 - Math.floor(gameResults.midi.seconds / 6));
  if (gameResults.daily?.solved) base += Math.max(100, 300 - Math.floor(gameResults.daily.seconds / 10));
  if (gameResults.atlas?.solved) base += Math.max(50, 160 - gameResults.atlas.guesses * 12);
  return Math.round(base * (Number(multiplier) || 1.0));
}

function localLbKey(dateStr) {
  return `dc_lb_cache_${dateStr}`;
}

function readLocalLeaderboard(dateStr) {
  try {
    const map = JSON.parse(localStorage.getItem(localLbKey(dateStr)) || "{}");
    return Object.values(map);
  } catch (_) {
    return [];
  }
}

function writeLocalLeaderboardEntry(dateStr, entry) {
  try {
    const key = localLbKey(dateStr);
    const map = JSON.parse(localStorage.getItem(key) || "{}");
    map[entry.id || getClientId()] = entry;
    localStorage.setItem(key, JSON.stringify(map));
  } catch (_) {}
}

async function ensureAnonAuth() {
  if (auth.currentUser) return auth.currentUser;
  try {
    const cred = await signInAnonymously(auth);
    return cred.user;
  } catch (_) {
    return null;
  }
}

export async function syncScoreToLeaderboard(dateStr, gameResults = {}, multiplier = 1.0) {
  if (!dateStr) return;
  const id = getClientId();
  const name = getPlayerName();
  const mult = Number(multiplier) || 1.0;
  const totalScore = scoreResultsLocal(gameResults, mult);

  const entry = {
    id,
    name,
    totalScore,
    multiplier: mult,
    ...gameResults,
    updatedAt: Date.now()
  };
  writeLocalLeaderboardEntry(dateStr, entry);

  try {
    await ensureAnonAuth();
    const ref = doc(db, "dailyLeaderboard", dateStr, "entries", id);
    await setDoc(ref, {
      ...entry,
      serverUpdatedAt: serverTimestamp()
    }, { merge: true });
  } catch (err) {
    console.warn("Firestore leaderboard sync fallback:", err);
  }
}

export async function fetchLeaderboard(dateStr) {
  if (!dateStr) return { rows: [] };
  const localRows = readLocalLeaderboard(dateStr);
  const byId = new Map();
  localRows.forEach(r => byId.set(r.id || r.name, r));

  try {
    await ensureAnonAuth();
    const snap = await getDocs(collection(db, "dailyLeaderboard", dateStr, "entries"));
    snap.forEach(d => {
      const data = d.data();
      byId.set(data.id || d.id, { id: d.id, ...data });
    });
  } catch (err) {
    console.warn("Firestore leaderboard read fallback:", err);
  }

  const rows = [...byId.values()].sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0));
  return { rows };
}

export async function getMaintenanceStatus() {
  try {
    await ensureAnonAuth();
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
  let unsub = () => {};
  ensureAnonAuth().then(() => {
    if (!auth.currentUser) {
      getMaintenanceStatus().then(callback);
      return;
    }
    unsub = onSnapshot(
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
  });
  return () => unsub();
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
  await ensureAnonAuth();
  await setDoc(MAINTENANCE_DOC(), payload, { merge: true });
  return payload;
}

onAuthStateChanged(auth, () => {});
