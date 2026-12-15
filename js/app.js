import { getPlayerName, setPlayerName, syncScoreToLeaderboard, fetchLeaderboard } from "./firebase.js";
import { initWordsmith } from "./games/wordsmith.js";
import { initLinks } from "./games/links.js";
import { initCrossword } from "./games/crosswords.js";
import { initAtlas } from "./games/atlas.js";

let puzzleData = null;
let activeDate = null;

function computeSignature(dateStr, gameKey, res) {
  const payload = `dc_v2|${dateStr}|${gameKey}|${Boolean(res.solved)}|${Boolean(res.revealed)}|${res.guesses ?? ""}|${res.mistakes ?? ""}|${res.seconds ?? ""}`;
  let h = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export function isResultAuthentic(dateStr, gameKey, res) {
  if (!res || typeof res !== "object") return false;
  if (res.revealed) return false;
  return res.sig === computeSignature(dateStr, gameKey, res);
}

export function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.add("hidden"), 2500);
}

export async function shareResultText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      showToast("Score copied to clipboard!");
      return;
    }
  } catch (_) {}

  if (navigator.share) {
    try {
      await navigator.share({ text });
      return;
    } catch (_) {}
  }

  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  document.body.removeChild(ta);
  showToast("Score copied to clipboard!");
}

export function getSavedResults(dateStr) {
  const raw = JSON.parse(localStorage.getItem(`dc_results_${dateStr}`) || "{}");
  const clean = {};
  for (const [k, v] of Object.entries(raw)) {
    if (isResultAuthentic(dateStr, k, v)) {
      clean[k] = v;
    }
  }
  return clean;
}

export async function recordGameResult(gameKey, resultObj) {
  if (resultObj.revealed) return;
  const cleanObj = {
    solved: Boolean(resultObj.solved),
    revealed: false,
    ...(resultObj.guesses !== undefined ? { guesses: Math.max(1, Math.min(20, Number(resultObj.guesses))) } : {}),
    ...(resultObj.mistakes !== undefined ? { mistakes: Math.max(0, Math.min(4, Number(resultObj.mistakes))) } : {}),
    ...(resultObj.seconds !== undefined ? { seconds: Math.max(1, Number(resultObj.seconds)) } : {})
  };
  cleanObj.sig = computeSignature(activeDate, gameKey, cleanObj);

  const current = getSavedResults(activeDate);
  current[gameKey] = cleanObj;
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

// Tab Navigation
document.getElementById("game-tabs").addEventListener("click", (e) => {
  const btn = e.target.closest(".tab");
  if (!btn) return;
  document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
  document.querySelectorAll(".game-view").forEach(v => v.classList.remove("active"));
  btn.classList.add("active");
  document.getElementById(`view-${btn.dataset.game}`).classList.add("active");
});

// Theme Toggle
document.getElementById("btn-theme").addEventListener("click", () => {
  document.body.classList.toggle("dark");
  localStorage.setItem("dc_dark", document.body.classList.contains("dark") ? "1" : "0");
});
if (localStorage.getItem("dc_dark") === "1") document.body.classList.add("dark");

// Colorblind Mode Toggle
const cbBtn = document.getElementById("btn-colorblind");
function applyColorblind(enabled) {
  document.body.classList.toggle("colorblind", enabled);
  cbBtn.classList.toggle("active-toggle", enabled);
  cbBtn.setAttribute("aria-pressed", enabled ? "true" : "false");
  localStorage.setItem("dc_cb", enabled ? "1" : "0");
}
cbBtn.addEventListener("click", () => {
  const next = !document.body.classList.contains("colorblind");
  applyColorblind(next);
  showToast(next ? "Colorblind mode ON" : "Colorblind mode OFF");
  window.dispatchEvent(new CustomEvent("dc:colorblind-change", { detail: next }));
});
if (localStorage.getItem("dc_cb") === "1") applyColorblind(true);

// Archive Picker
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

  const { rows } = await fetchLeaderboard(activeDate);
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
