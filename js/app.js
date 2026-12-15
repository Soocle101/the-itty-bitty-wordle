import { getPlayerName, setPlayerName, syncScoreToLeaderboard, fetchLeaderboard } from "./firebase.js";
import { initWordsmith } from "./games/wordsmith.js";
import { initLinks } from "./games/links.js";
import { initCrossword } from "./games/crosswords.js";
import { initAtlas } from "./games/atlas.js";

const GAME_KEYS = ["wordsmith", "links", "mini", "midi", "daily", "atlas"];
const GAME_NAMES = {
  wordsmith: "Wordsmith",
  links: "Links",
  mini: "The Mini",
  midi: "The Midi",
  daily: "Daily Crossword",
  atlas: "Atlas"
};

let puzzleData = null;
let activeDate = null;
let activeTab = "wordsmith";
let selectedLeaderboardRow = null;
const mountedTabs = new Set();
const editionCache = new Map();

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
  if (!res || typeof res !== "object" || res.revealed) return false;
  return res.sig === computeSignature(dateStr, gameKey, res);
}

export function showToast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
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
  if (!dateStr) return {};
  const raw = JSON.parse(localStorage.getItem(`dc_results_${dateStr}`) || "{}");
  const clean = {};
  for (const [k, v] of Object.entries(raw)) {
    if (isResultAuthentic(dateStr, k, v)) clean[k] = v;
  }
  return clean;
}

function getAllRecordedDates() {
  const dates = new Set();
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith("dc_results_")) {
      dates.add(key.slice("dc_results_".length));
    }
  }
  if (activeDate) dates.add(activeDate);
  return [...dates].sort();
}

function prevCalendarDay(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

function computeStatsSummary() {
  const dates = getAllRecordedDates();
  const perGame = {};
  GAME_KEYS.forEach(k => {
    perGame[k] = { played: 0, won: 0, streak: 0, bestStreak: 0, bestMetric: null };
  });

  const anySolvedDays = new Set();

  dates.forEach(dStr => {
    const res = getSavedResults(dStr);
    GAME_KEYS.forEach(k => {
      const r = res[k];
      if (!r) return;
      const g = perGame[k];
      g.played++;
      if (r.solved) {
        g.won++;
        g.streak++;
        if (g.streak > g.bestStreak) g.bestStreak = g.streak;
        anySolvedDays.add(dStr);

        if (k === "wordsmith" || k === "atlas") {
          if (g.bestMetric === null || r.guesses < g.bestMetric) g.bestMetric = r.guesses;
        } else if (k === "links") {
          if (g.bestMetric === null || r.mistakes < g.bestMetric) g.bestMetric = r.mistakes;
        } else if (k === "mini" || k === "midi" || k === "daily") {
          if (g.bestMetric === null || r.seconds < g.bestMetric) g.bestMetric = r.seconds;
        }
      } else {
        g.streak = 0;
      }
    });
  });

  let currentDailyStreak = 0;
  let bestDailyStreak = 0;
  let running = 0;
  let prevDay = null;

  for (const dStr of [...anySolvedDays].sort()) {
    if (prevDay && prevCalendarDay(dStr) === prevDay) running++;
    else running = 1;
    if (running > bestDailyStreak) bestDailyStreak = running;
    prevDay = dStr;
  }

  if (anySolvedDays.size > 0) {
    const sorted = [...anySolvedDays].sort();
    let cursor = sorted[sorted.length - 1];
    while (anySolvedDays.has(cursor)) {
      currentDailyStreak++;
      cursor = prevCalendarDay(cursor);
    }
  }

  let totalPlayed = 0;
  let totalWon = 0;
  GAME_KEYS.forEach(k => {
    totalPlayed += perGame[k].played;
    totalWon += perGame[k].won;
  });

  const winRate = totalPlayed ? Math.round((totalWon / totalPlayed) * 100) : 0;
  return { totalPlayed, totalWon, winRate, currentDailyStreak, bestDailyStreak, perGame };
}

function formatBestMetric(gameKey, val) {
  if (val === null || val === undefined) return "—";
  if (gameKey === "wordsmith") return `${val}/6`;
  if (gameKey === "links") return `${val} err`;
  if (gameKey === "mini" || gameKey === "midi" || gameKey === "daily") return `${val}s`;
  if (gameKey === "atlas") return `${val} ${val === 1 ? "guess" : "guesses"}`;
  return "—";
}

function renderStatsModal() {
  const summary = computeStatsSummary();
  const kpisEl = document.getElementById("stats-kpis");
  const bodyEl = document.getElementById("stats-body");
  if (!kpisEl || !bodyEl) return;

  kpisEl.innerHTML = `
    <div class="stat-tile"><div class="stat-value">${summary.currentDailyStreak}</div><div class="stat-label">Day Streak</div></div>
    <div class="stat-tile"><div class="stat-value">${summary.bestDailyStreak}</div><div class="stat-label">Best Streak</div></div>
    <div class="stat-tile"><div class="stat-value">${summary.winRate}%</div><div class="stat-label">Win Rate</div></div>
    <div class="stat-tile"><div class="stat-value">${summary.totalWon}/${summary.totalPlayed}</div><div class="stat-label">Solved</div></div>
  `;

  bodyEl.innerHTML = "";
  const frag = document.createDocumentFragment();
  GAME_KEYS.forEach(k => {
    const g = summary.perGame[k];
    const pct = g.played ? Math.round((g.won / g.played) * 100) : 0;
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${GAME_NAMES[k]}</strong></td>
      <td>${g.played}</td>
      <td>${g.played ? `${pct}%` : "—"}</td>
      <td>${g.streak}</td>
      <td>${g.bestStreak}</td>
      <td>${formatBestMetric(k, g.bestMetric)}</td>
    `;
    frag.appendChild(tr);
  });
  bodyEl.appendChild(frag);
}

function computeTotalPoints(gameResults, multiplier = 1.0) {
  let baseScore = 0;
  if (gameResults.wordsmith?.solved) baseScore += Math.max(50, 160 - gameResults.wordsmith.guesses * 15);
  if (gameResults.links?.solved) baseScore += Math.max(60, 150 - gameResults.links.mistakes * 20);
  if (gameResults.mini?.solved) baseScore += Math.max(50, 150 - Math.floor(gameResults.mini.seconds / 3));
  if (gameResults.midi?.solved) baseScore += Math.max(75, 200 - Math.floor(gameResults.midi.seconds / 6));
  if (gameResults.daily?.solved) baseScore += Math.max(100, 300 - Math.floor(gameResults.daily.seconds / 10));
  if (gameResults.atlas?.solved) baseScore += Math.max(50, 160 - gameResults.atlas.guesses * 12);
  return Math.round(baseScore * multiplier);
}

function formatPlayerScorecardText(playerName, totalPts, dateStr, diffObj, res) {
  const mult = diffObj?.multiplier || 1.0;
  const computedPts = typeof totalPts === "number" ? totalPts : computeTotalPoints(res, mult);
  const diffLabel = diffObj?.label ? ` · ${diffObj.label} (${mult}×)` : "";

  const wsLine = res.wordsmith
    ? (res.wordsmith.solved ? `✅ ${res.wordsmith.guesses}/6` : "❌ X/6")
    : "⬜ —";
  const lkLine = res.links
    ? (res.links.solved ? `✅ ${4 - res.links.mistakes}/4 lives` : "❌ X/4")
    : "⬜ —";
  const miniLine = res.mini?.solved ? `✅ ${res.mini.seconds}s` : "⬜ —";
  const midiLine = res.midi?.solved ? `✅ ${res.midi.seconds}s` : "⬜ —";
  const dailyLine = res.daily?.solved ? `✅ ${res.daily.seconds}s` : "⬜ —";
  const atlasLine = res.atlas?.solved
    ? `✅ ${res.atlas.guesses} ${res.atlas.guesses === 1 ? "guess" : "guesses"}`
    : "⬜ —";

  return [
    `🐞 the itty bitty — ${playerName} (${dateStr}${diffLabel})`,
    `🏆 Total Points: ${computedPts}`,
    `• Wordsmith: ${wsLine}`,
    `• Links: ${lkLine}`,
    `• The Mini: ${miniLine}`,
    `• The Midi: ${midiLine}`,
    `• Daily Crossword: ${dailyLine}`,
    `• Atlas: ${atlasLine}`
  ].join("\n");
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
  GAME_KEYS.forEach(k => {
    const badge = document.getElementById(`badge-${k}`);
    if (badge) badge.textContent = res[k]?.solved ? "✅" : "";
  });
}

function mountTab(gameKey) {
  if (!puzzleData || mountedTabs.has(gameKey)) return;
  mountedTabs.add(gameKey);

  const el = document.getElementById(`view-${gameKey}`);
  if (gameKey === "wordsmith") initWordsmith(el, puzzleData.wordsmith, activeDate);
  else if (gameKey === "links") initLinks(el, puzzleData.links, activeDate);
  else if (gameKey === "mini") initCrossword(el, puzzleData.crosswords.mini, "mini", activeDate);
  else if (gameKey === "midi") initCrossword(el, puzzleData.crosswords.midi, "midi", activeDate);
  else if (gameKey === "daily") initCrossword(el, puzzleData.crosswords.daily, "daily", activeDate);
  else if (gameKey === "atlas") initAtlas(el, puzzleData.atlas, activeDate);
}

async function loadEdition(dateOverride = null) {
  const cacheKey = dateOverride || "latest";
  let data = editionCache.get(cacheKey);

  if (!data) {
    const path = dateOverride ? `data/archive/${dateOverride}.json` : `data/daily.json?t=${Math.floor(Date.now() / 60000)}`;
    const resp = await fetch(path);
    if (!resp.ok) {
      showToast("No archived puzzle found for that date.");
      return;
    }
    data = await resp.json();
    editionCache.set(cacheKey, data);
    editionCache.set(data.date, data);
  }

  puzzleData = data;
  activeDate = puzzleData.date;
  mountedTabs.clear();

  document.getElementById("edition-date").textContent = `Edition: ${activeDate}`;
  const diff = puzzleData.difficulty || { level: 2, label: "Standard", multiplier: 1.0 };
  const diffEl = document.getElementById("difficulty-badge");
  diffEl.textContent = `${diff.label} (${diff.multiplier}× Pts)`;
  diffEl.className = `diff-pill diff-${diff.level}`;

  document.getElementById("archive-picker").value = activeDate;
  updateBadges();

  mountTab(activeTab);
}

// Tab Navigation
document.getElementById("game-tabs").addEventListener("click", (e) => {
  const btn = e.target.closest(".tab");
  if (!btn) return;
  activeTab = btn.dataset.game;
  document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
  document.querySelectorAll(".game-view").forEach(v => v.classList.remove("active"));
  btn.classList.add("active");
  document.getElementById(`view-${activeTab}`).classList.add("active");
  mountTab(activeTab);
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

// Stats & Streaks Modal
const statsModal = document.getElementById("modal-stats");
function openModalSafe(dialogEl) {
  if (!dialogEl) return;
  if (typeof dialogEl.showModal === "function") dialogEl.showModal();
  else dialogEl.setAttribute("open", "");
}
function closeModalSafe(dialogEl) {
  if (!dialogEl) return;
  if (typeof dialogEl.close === "function") dialogEl.close();
  else dialogEl.removeAttribute("open");
}

document.getElementById("close-stats").addEventListener("click", () => closeModalSafe(statsModal));
document.getElementById("btn-stats").addEventListener("click", () => {
  renderStatsModal();
  openModalSafe(statsModal);
});

// Profile Modal
const profileModal = document.getElementById("modal-profile");
document.getElementById("profile-label").textContent = getPlayerName();
document.getElementById("btn-profile").addEventListener("click", () => {
  document.getElementById("input-username").value = getPlayerName() === "Anonymous" ? "" : getPlayerName();
  openModalSafe(profileModal);
});
document.getElementById("save-profile").addEventListener("click", () => {
  const val = document.getElementById("input-username").value.trim();
  if (val) {
    setPlayerName(val);
    document.getElementById("profile-label").textContent = val;
    const mult = puzzleData?.difficulty?.multiplier || 1.0;
    syncScoreToLeaderboard(activeDate, getSavedResults(activeDate), mult);
    closeModalSafe(profileModal);
    showToast("Profile updated!");
  }
});

// Leaderboard Modal (Per-Player Scorecard Share)
const lbModal = document.getElementById("modal-leaderboard");
document.getElementById("close-lb").addEventListener("click", () => closeModalSafe(lbModal));

function shareSpecificPlayer(rowObj) {
  if (!activeDate) return;
  if (rowObj) {
    shareResultText(formatPlayerScorecardText(
      rowObj.name || "Anonymous",
      rowObj.totalScore ?? 0,
      activeDate,
      puzzleData?.difficulty,
      rowObj
    ));
    return;
  }
  const myRes = getSavedResults(activeDate);
  const mult = puzzleData?.difficulty?.multiplier || 1.0;
  shareResultText(formatPlayerScorecardText(
    getPlayerName(),
    computeTotalPoints(myRes, mult),
    activeDate,
    puzzleData?.difficulty,
    myRes
  ));
}

document.getElementById("btn-share-all").addEventListener("click", () => {
  shareSpecificPlayer(selectedLeaderboardRow);
});

document.getElementById("btn-leaderboard").addEventListener("click", async () => {
  if (!activeDate) return;
  selectedLeaderboardRow = null;
  document.getElementById("lb-date").textContent = activeDate;
  const tbody = document.getElementById("lb-body");
  const status = document.getElementById("lb-status");
  tbody.innerHTML = "";
  status.textContent = "Loading standings...";
  openModalSafe(lbModal);

  const { rows } = await fetchLeaderboard(activeDate);
  status.textContent = rows.length ? "Click Share on any row to copy that player's scorecard." : "No scores recorded yet today. Be the first!";

  const frag = document.createDocumentFragment();
  rows.forEach((r, idx) => {
    const tr = document.createElement("tr");
    tr.className = "lb-row";
    tr.innerHTML = `
      <td>${idx + 1}</td>
      <td><strong>${r.name || "Anonymous"}</strong></td>
      <td><strong>${r.totalScore || 0}</strong></td>
      <td>${r.wordsmith?.solved ? `${r.wordsmith.guesses}/6` : "—"}</td>
      <td>${r.links?.solved ? `${r.links.mistakes} err` : "—"}</td>
      <td>${r.mini?.solved ? `${r.mini.seconds}s` : "—"}</td>
      <td>${r.midi?.solved ? `${r.midi.seconds}s` : "—"}</td>
      <td>${r.daily?.solved ? `${r.daily.seconds}s` : "—"}</td>
      <td>${r.atlas?.solved ? `${r.atlas.guesses} guesses` : "—"}</td>
      <td><button type="button" class="btn-share-sm" data-row-idx="${idx}">📤 Share</button></td>
    `;
    tr.querySelector(".btn-share-sm").addEventListener("click", (ev) => {
      ev.stopPropagation();
      tbody.querySelectorAll("tr").forEach(el => el.classList.remove("selected-player"));
      tr.classList.add("selected-player");
      selectedLeaderboardRow = r;
      shareSpecificPlayer(r);
    });
    tr.addEventListener("click", () => {
      tbody.querySelectorAll("tr").forEach(el => el.classList.remove("selected-player"));
      tr.classList.add("selected-player");
      selectedLeaderboardRow = r;
    });
    frag.appendChild(tr);
  });
  tbody.appendChild(frag);
});

loadEdition();
