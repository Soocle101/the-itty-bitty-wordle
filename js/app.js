import {
  getPlayerName,
  setPlayerName,
  syncScoreToLeaderboard,
  fetchLeaderboard,
  getMaintenanceStatus,
  subscribeMaintenanceStatus,
  setMaintenanceMode
} from "./firebase.js";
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

// SHA-256 hex digest of your admin passcode.
const ADMIN_PASSCODE_SHA256 = "c8c8221f11473a726d4d599f07b5aeec723fd7d3165f886fb12f037076be6b59";
const ADMIN_SESSION_KEY = "dc_admin_unlocked_v1";
const ADMIN_LOCK_KEY = "dc_admin_lock_v1";
const MAX_ADMIN_ATTEMPTS = 4;
const LOCKOUT_MS = 5 * 60 * 1000;

let puzzleData = null;
let activeDate = null;
let activeTab = "wordsmith";
let selectedLeaderboardRow = null;
let latestMaintenance = { enabled: false, message: "We're tuning up puzzles and systems. Back shortly!" };
const mountedTabs = new Set();
const editionCache = new Map();

async function sha256Hex(input) {
  const buf = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

function isAdminSessionUnlocked() {
  try {
    return sessionStorage.getItem(ADMIN_SESSION_KEY) === ADMIN_PASSCODE_SHA256;
  } catch (_) {
    return false;
  }
}

function setAdminSessionUnlocked(unlocked) {
  try {
    if (unlocked) sessionStorage.setItem(ADMIN_SESSION_KEY, ADMIN_PASSCODE_SHA256);
    else sessionStorage.removeItem(ADMIN_SESSION_KEY);
  } catch (_) {}
  applyMaintenanceView();
}

function getAdminLockState() {
  try {
    return JSON.parse(localStorage.getItem(ADMIN_LOCK_KEY) || '{"fails":0,"until":0}');
  } catch (_) {
    return { fails: 0, until: 0 };
  }
}

function setAdminLockState(st) {
  try {
    localStorage.setItem(ADMIN_LOCK_KEY, JSON.stringify(st));
  } catch (_) {}
}

function applyMaintenanceView() {
  const screen = document.getElementById("maintenance-screen");
  const msgEl = document.getElementById("maintenance-msg");
  const toggleEl = document.getElementById("toggle-maintenance-mode");
  const pillEl = document.getElementById("maint-status-pill");
  const msgInput = document.getElementById("input-maintenance-msg");

  const isEnabled = Boolean(latestMaintenance?.enabled);
  const msg = latestMaintenance?.message || "We're tuning up puzzles and systems. Back shortly!";
  const unlocked = isAdminSessionUnlocked();

  if (msgEl) msgEl.textContent = msg;
  if (screen) {
    // Visitors see the maintenance lock screen; an unlocked Admin can still use & toggle the site
    screen.classList.toggle("hidden", !(isEnabled && !unlocked));
  }
  document.body.classList.toggle("maintenance-active", isEnabled && !unlocked);

  if (toggleEl) toggleEl.checked = isEnabled;
  if (pillEl) {
    pillEl.textContent = isEnabled ? "ON" : "OFF";
    pillEl.className = `diff-pill ${isEnabled ? "diff-5" : "diff-1"}`;
  }
  if (msgInput && document.activeElement !== msgInput) {
    msgInput.value = msg;
  }
}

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
      showToast("Scorecard copied to clipboard!");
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
  showToast("Scorecard copied to clipboard!");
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

function rowMultiplierOrFallback(diffObj, res) {
  if (typeof res?.multiplier === "number" && res.multiplier > 0) return res.multiplier;
  if (typeof diffObj?.multiplier === "number" && diffObj.multiplier > 0) return diffObj.multiplier;
  return 1.0;
}

function formatPlayerScorecardText(playerName, rawPts, dateStr, diffObj, res) {
  const mult = Number(rowMultiplierOrFallback(diffObj, res));
  const hasAnyGame = GAME_KEYS.some(k => Boolean(res?.[k]?.solved) || Boolean(res?.[k]?.guesses) || Boolean(res?.[k]?.seconds) || res?.[k]?.mistakes !== undefined);
  const pts = typeof rawPts === "number" && rawPts > 0
    ? rawPts
    : (hasAnyGame ? computeTotalPoints(res, mult) : 0);

  const lines = [`🐞 the itty bitty — ${playerName} (${dateStr})`];
  if (pts > 0) lines.push(`🏆 Points: ${pts}`);

  const gameLines = [];
  if (res?.wordsmith?.solved) gameLines.push(`• Wordsmith: ${res.wordsmith.guesses}/6`);
  if (res?.links?.solved) gameLines.push(`• Links: ${4 - res.links.mistakes}/4 lives`);
  if (res?.mini?.solved) gameLines.push(`• The Mini: ${res.mini.seconds}s`);
  if (res?.midi?.solved) gameLines.push(`• The Midi: ${res.midi.seconds}s`);
  if (res?.daily?.solved) gameLines.push(`• Daily Crossword: ${res.daily.seconds}s`);
  if (res?.atlas?.solved) gameLines.push(`• Atlas: ${res.atlas.guesses} ${res.atlas.guesses === 1 ? "guess" : "guesses"}`);

  if (gameLines.length) {
    lines.push(...gameLines);
  } else {
    lines.push("• No completed puzzles recorded yet");
  }
  return lines.join("\n");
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

async function loadEdition(dateOverride = null, forceFresh = false) {
  const cacheKey = dateOverride || "latest";
  let data = forceFresh ? null : editionCache.get(cacheKey);

  if (!data) {
    const bust = forceFresh ? Date.now() : Math.floor(Date.now() / 60000);
    const path = dateOverride ? `data/archive/${dateOverride}.json?v=${bust}` : `data/daily.json?v=${bust}`;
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

// Performance Mode Toggle
const perfBtn = document.getElementById("btn-perf");
function applyPerfMode(enabled) {
  document.body.classList.toggle("perf-mode", enabled);
  perfBtn.classList.toggle("active-toggle", enabled);
  perfBtn.setAttribute("aria-pressed", enabled ? "true" : "false");
  localStorage.setItem("dc_perf", enabled ? "1" : "0");
}
perfBtn.addEventListener("click", () => {
  const next = !document.body.classList.contains("perf-mode");
  applyPerfMode(next);
  showToast(next ? "Performance mode ON" : "Performance mode OFF");
});
if (localStorage.getItem("dc_perf") === "1") applyPerfMode(true);

// Archive Picker
document.getElementById("archive-picker").addEventListener("change", (e) => {
  if (e.target.value) loadEdition(e.target.value);
});

// Safe Dialog Helpers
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

// Stats & Streaks Modal
const statsModal = document.getElementById("modal-stats");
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
      rowObj.totalScore,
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
    const pts = typeof r.totalScore === "number" ? r.totalScore : computeTotalPoints(r, r.multiplier || 1.0);
    const tr = document.createElement("tr");
    tr.className = "lb-row";
    tr.innerHTML = `
      <td>${idx + 1}</td>
      <td><strong>${r.name || "Anonymous"}</strong></td>
      <td><strong>${pts}</strong></td>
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

// Admin Telemetry, Maintenance Mode & Diagnostics Modal
const adminModal = document.getElementById("modal-admin");
const maintToggleEl = document.getElementById("toggle-maintenance-mode");
const maintMsgInput = document.getElementById("input-maintenance-msg");

function renderAdminPanel() {
  if (!isAdminSessionUnlocked()) return;
  applyMaintenanceView();

  const metricsEl = document.getElementById("admin-metrics");
  const jsonEl = document.getElementById("admin-json");
  if (!metricsEl || !jsonEl) return;

  let storageBytes = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i) || "";
    const v = localStorage.getItem(k) || "";
    storageBytes += (k.length + v.length) * 2;
  }

  const dictCached = Boolean(localStorage.getItem("dc_valid_words_v1"));
  const perfActive = document.body.classList.contains("perf-mode");
  const cbActive = document.body.classList.contains("colorblind");

  metricsEl.innerHTML = `
    <div class="stat-tile"><div class="stat-value">${activeDate || "—"}</div><div class="stat-label">Edition</div></div>
    <div class="stat-tile"><div class="stat-value">${mountedTabs.size}/6</div><div class="stat-label">Mounted Tabs</div></div>
    <div class="stat-tile"><div class="stat-value">${Math.round(storageBytes / 1024)} KB</div><div class="stat-label">LocalStorage</div></div>
    <div class="stat-tile"><div class="stat-value">${dictCached ? "Ready" : "Cold"}</div><div class="stat-label">Word Bank</div></div>
    <div class="stat-tile"><div class="stat-value">${perfActive ? "ON" : "OFF"}</div><div class="stat-label">Perf Mode</div></div>
    <div class="stat-tile"><div class="stat-value">${cbActive ? "ON" : "OFF"}</div><div class="stat-label">Colorblind</div></div>
  `;

  jsonEl.textContent = JSON.stringify({
    playerName: getPlayerName(),
    activeDate,
    activeTab,
    maintenance: latestMaintenance,
    difficulty: puzzleData?.difficulty || null,
    cachedEditions: [...editionCache.keys()],
    todayResults: getSavedResults(activeDate)
  }, null, 2);
}

async function requestAdminAccess() {
  if (isAdminSessionUnlocked()) {
    renderAdminPanel();
    openModalSafe(adminModal);
    return;
  }

  const lock = getAdminLockState();
  const now = Date.now();
  if (lock.until && now < lock.until) {
    const secLeft = Math.ceil((lock.until - now) / 1000);
    showToast(`Admin locked (${secLeft}s cooldown)`);
    return;
  }

  const entered = window.prompt("Enter Admin Passcode:");
  if (entered === null) return;

  const hash = await sha256Hex(entered);
  if (hash === ADMIN_PASSCODE_SHA256) {
    setAdminLockState({ fails: 0, until: 0 });
    setAdminSessionUnlocked(true);
    renderAdminPanel();
    openModalSafe(adminModal);
    showToast("Admin unlocked");
  } else {
    const nextFails = (lock.fails || 0) + 1;
    if (nextFails >= MAX_ADMIN_ATTEMPTS) {
      setAdminLockState({ fails: 0, until: now + LOCKOUT_MS });
      showToast("Too many attempts — locked for 5m");
    } else {
      setAdminLockState({ fails: nextFails, until: 0 });
      showToast(`Invalid passcode (${nextFails}/${MAX_ADMIN_ATTEMPTS})`);
    }
  }
}

maintToggleEl?.addEventListener("change", () => {
  const pillEl = document.getElementById("maint-status-pill");
  if (pillEl) {
    pillEl.textContent = maintToggleEl.checked ? "ON" : "OFF";
    pillEl.className = `diff-pill ${maintToggleEl.checked ? "diff-5" : "diff-1"}`;
  }
});

document.getElementById("btn-save-maintenance")?.addEventListener("click", async () => {
  if (!isAdminSessionUnlocked()) return closeModalSafe(adminModal);
  const enabled = Boolean(maintToggleEl?.checked);
  const message = (maintMsgInput?.value || "").trim() || "We're tuning up puzzles and systems. Back shortly!";
  latestMaintenance = await setMaintenanceMode(enabled, message);
  applyMaintenanceView();
  renderAdminPanel();
  showToast(enabled ? "Maintenance mode turned ON" : "Maintenance mode turned OFF");
});

document.getElementById("btn-admin-lock")?.addEventListener("click", () => {
  setAdminSessionUnlocked(false);
  closeModalSafe(adminModal);
  showToast("Admin session locked");
});

document.getElementById("btn-maintenance-admin")?.addEventListener("click", requestAdminAccess);
document.getElementById("close-admin").addEventListener("click", () => closeModalSafe(adminModal));
document.getElementById("btn-admin").addEventListener("click", requestAdminAccess);
document.getElementById("btn-admin-refresh").addEventListener("click", () => {
  if (!isAdminSessionUnlocked()) return closeModalSafe(adminModal);
  renderAdminPanel();
});
document.getElementById("btn-admin-reload-latest").addEventListener("click", async () => {
  if (!isAdminSessionUnlocked()) return closeModalSafe(adminModal);
  await loadEdition(null, true);
  renderAdminPanel();
  showToast("Reloaded latest edition");
});
document.getElementById("btn-admin-clear-today").addEventListener("click", async () => {
  if (!isAdminSessionUnlocked()) return closeModalSafe(adminModal);
  if (!activeDate) return;
  localStorage.removeItem(`dc_results_${activeDate}`);
  localStorage.removeItem(`dc_ws_${activeDate}`);
  localStorage.removeItem(`dc_links_${activeDate}`);
  localStorage.removeItem(`dc_atlas_${activeDate}`);
  ["mini", "midi", "daily"].forEach(m => localStorage.removeItem(`dc_cw_${m}_${activeDate}`));
  await loadEdition(activeDate, false);
  renderAdminPanel();
  showToast("Reset today's local puzzle saves");
});
document.getElementById("btn-admin-clear-cache").addEventListener("click", () => {
  if (!isAdminSessionUnlocked()) return closeModalSafe(adminModal);
  localStorage.removeItem("dc_valid_words_v1");
  editionCache.clear();
  renderAdminPanel();
  showToast("Cleared dictionary & edition cache");
});

// Initialize Maintenance Status & Edition
getMaintenanceStatus().then((st) => {
  if (st) {
    latestMaintenance = st;
    applyMaintenanceView();
  }
});

subscribeMaintenanceStatus((st) => {
  if (st) {
    latestMaintenance = st;
    applyMaintenanceView();
  }
});

loadEdition();
