import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, doc, setDoc, getDocs, collection, query, orderBy, limit } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

// REPLACE WITH YOUR FIREBASE PROJECT CONFIG
const FIREBASE_CONFIG = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

let db = null;
let currentUser = null;
const isConfigured = FIREBASE_CONFIG.apiKey !== "YOUR_API_KEY";

if (isConfigured) {
  const app = initializeApp(FIREBASE_CONFIG);
  const auth = getAuth(app);
  db = getFirestore(app);
  signInAnonymously(auth).catch(console.error);
  onAuthStateChanged(auth, (user) => { currentUser = user; });
}

export function getPlayerName() {
  return localStorage.getItem("dc_player_name") || "Anonymous";
}

export function setPlayerName(name) {
  localStorage.setItem("dc_player_name", name.trim());
}

export async function syncScoreToLeaderboard(dateStr, gameResults, multiplier = 1.0) {
  if (!isConfigured || !db || !currentUser) return;

  let baseScore = 0;
  if (gameResults.wordsmith?.solved) baseScore += Math.max(50, 160 - gameResults.wordsmith.guesses * 15);
  if (gameResults.links?.solved) baseScore += Math.max(60, 150 - gameResults.links.mistakes * 20);
  if (gameResults.mini?.solved) baseScore += Math.max(50, 150 - Math.floor(gameResults.mini.seconds / 3));
  if (gameResults.midi?.solved) baseScore += Math.max(75, 200 - Math.floor(gameResults.midi.seconds / 6));
  if (gameResults.daily?.solved) baseScore += Math.max(100, 300 - Math.floor(gameResults.daily.seconds / 10));
  if (gameResults.atlas?.solved) baseScore += Math.max(50, 160 - gameResults.atlas.guesses * 12);

  const totalScore = Math.round(baseScore * multiplier);

  const ref = doc(db, "leaderboards", dateStr, "entries", currentUser.uid);
  await setDoc(ref, {
    name: getPlayerName(),
    totalScore,
    multiplier,
    ...gameResults,
    updatedAt: Date.now()
  }, { merge: true });
}

export async function fetchLeaderboard(dateStr) {
  if (!isConfigured || !db) {
    return { configured: false, rows: [] };
  }
  const q = query(
    collection(db, "leaderboards", dateStr, "entries"),
    orderBy("totalScore", "desc"),
    limit(25)
  );
  const snap = await getDocs(q);
  return { configured: true, rows: snap.docs.map(d => d.data()) };
}
