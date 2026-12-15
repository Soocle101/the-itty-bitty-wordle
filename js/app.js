import { getPlayerName, setPlayerName, syncScoreToLeaderboard, fetchLeaderboard } from "./firebase.js";
import { initWordsmith } from "./games/wordsmith.js";
import { initLinks } from "./games/links.js";
import { initCrossword } from "./games/crosswords.js";
import { initAtlas } from "./games/atlas.js";

let puzzleData = null;
let activeDate = null;

export function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.add("hidden"), 2400);
}

export function getSavedResults(dateStr) {
  return JSON.parse(localStorage.getItem(`dc_results_${dateStr}`) || "{}");
}

export async function recordGameResult(gameKey, resultObj) {
  const current = getSavedResults(activeDate);
  current[gameKey] = resultObj;
  localStorage.setItem(`dc_results_${activeDate}`, JSON.stringify(current));
  updateBadges();
  const mult = puzzleData?.difficulty?.multiplier || 1.0;
  await syncScoreToLeaderboard(activeDate, current, mult);
}

function updateBadges() {
  const res = getSavedResults(activeDate);
  ["wordsmith", "links", "mini", "midi", "daily", "atlas"].forEach(k => {
    const badge = document.getElementById(`badge-${k}`);
    if (badge) badge.textContent = res[k]?.solved ? "✅" : "";
  });
}

async function loadEdition(dateOverride = null) {
  const path = dateOverride ? `data/archive/${dateOverride}.json` : `data/daily.json?t=${Date.now()}`;
  const resp = await fetch(path);
  if (!resp.ok) {
    showToast("No archived puzzle found for that date.");
    return;
  }
  puzzleData = await resp.json();
  activeDate = puzzleData.date;

  document.getElementById("edition-date").textContent = `Edition: ${activeDate}`;
  const diff = puzzleData.difficulty || { level: 2, label: "Standard", multiplier: 1.0 };
  const diffEl = document.getElementById("difficulty-badge");
  diffEl.textContent = `${diff.label} (${diff.multiplier}× Pts)`;
  diffEl.className = `diff-pill diff-${diff.level}`;

  document.getElementById("archive-picker").value = activeDate;
  updateBadges();

  initWordsmith(document.getElementById("view-wordsmith"), puzzleData.wordsmith, activeDate);
  initLinks(document.getElementById("view-links"), puzzleData.links, activeDate);
  initCrossword(document.getElementById("view-mini"), puzzleData.crosswords.mini, "mini", activeDate);
  initCrossword(document.getElementById("view-midi"), puzzleData.crosswords.midi, "midi", activeDate);
  initCrossword(document.getElementById("view-daily"), puzzleData.crosswords.daily, "daily", activeDate);
  initAtlas(document.getElementById("view-atlas"), puzzleData.atlas, activeDate);
}

// UI Bindings
document.getElementById("game-tabs").addEventListener("click", (e) => {
  const btn = e.target.closest(".tab");
  if (!btn) return;
  document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
  document.querySelectorAll(".game-view").forEach(v => v.classList.remove("active"));
  btn.classList.add("active");
  document.getElementById(`view-${btn.dataset.game}`).classList.add("active");
});

document.getElementById("btn-theme").addEventListener("click", () => {
  document.body.classList.toggle("dark");
  localStorage.setItem("dc_dark", document.body.classList.contains("dark") ? "1" : "0");
});
if (localStorage.getItem("dc_dark") === "1") document.body.classList.add("dark");

document.getElementById("archive-picker").addEventListener("change", (e) => {
  if (e.target.value) loadEdition(e.target.value);
});

// Profile Modal
const profileModal = document.getElementById("modal-profile");
document.getElementById("profile-label").textContent = getPlayerName();
document.getElementById("btn-profile").addEventListener("click", () => {
  document.getElementById("input-username").value = getPlayerName() === "Anonymous" ? "" : getPlayerName();
  profileModal.showModal();
});
document.getElementById("save-profile").addEventListener("click", () => {
  const val = document.getElementById("input-username").value.trim();
  if (val) {
    setPlayerName(val);
    document.getElementById("profile-label").textContent = val;
    const mult = puzzleData?.difficulty?.multiplier || 1.0;
    syncScoreToLeaderboard(activeDate, getSavedResults(activeDate), mult);
    profileModal.close();
    showToast("Profile updated!");
  }
});

// Leaderboard Modal
const lbModal = document.getElementById("modal-leaderboard");
document.getElementById("close-lb").addEventListener("click", () => lbModal.close());
document.getElementById("btn-leaderboard").addEventListener("click", async () => {
  document.getElementById("lb-date").textContent = activeDate;
  const tbody = document.getElementById("lb-body");
  const status = document.getElementById("lb-status");
  tbody.innerHTML = "";
  status.textContent = "Loading standings...";
  lbModal.showModal();

  const { configured, rows } = await fetchLeaderboard(activeDate);
  if (!configured) {
    status.textContent = "Firebase not configured yet. Add your firebaseConfig in js/firebase.js to enable live standings.";
    return;
  }
  status.textContent = rows.length ? "" : "No scores recorded yet today. Be the first!";
  rows.forEach((r, idx) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${idx + 1}</td>
      <td><strong>${r.name}</strong></td>
      <td><strong>${r.totalScore || 0}</strong></td>
      <td>${r.wordsmith?.solved ? `${r.wordsmith.guesses}/6` : "—"}</td>
      <td>${r.links?.solved ? `${r.links.mistakes} err` : "—"}</td>
      <td>${r.mini?.solved ? `${r.mini.seconds}s` : "—"}</td>
      <td>${r.midi?.solved ? `${r.midi.seconds}s` : "—"}</td>
      <td>${r.daily?.solved ? `${r.daily.seconds}s` : "—"}</td>
      <td>${r.atlas?.solved ? `${r.atlas.guesses} guesses` : "—"}</td>
    `;
    tbody.appendChild(tr);
  });
});

loadEdition();
