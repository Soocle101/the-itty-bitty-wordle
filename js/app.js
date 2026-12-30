import { initWordsmith } from "./games/wordsmith.js?v=20261230-40";
import { initLinks } from "./games/links.js?v=20261230-40";
import { initCrossword } from "./games/crosswords.js?v=20261230-40";
import { initAtlas } from "./games/atlas.js?v=20261230-40";
import { clearWordsmithDictionaryCache } from "./wordsmith-dictionary.js?v=20261230-40";
import { clearLocalGameData } from "./local-data.js?v=20261230-40";
import { cleanShareGrid, formatGameScorecards, formatEvilFullDayCard } from "./share-cards.js?v=20261230-40";
import { createAutomaticBackup, isSignificantSaveChange } from "./automatic-backup.js?v=20261230-40";
import {
  playerScope, playerSaveKey, clearPlayerScope, importSaves, resultDates, readEditionSaves,
  validateEditionSaves, restoreEditionSaves
} from "./player-saves.js?v=20261230-40";

let firebaseServices;
let firebaseLoadTimer;
try {
  firebaseServices = await Promise.race([
    import("./firebase.js?v=20261230-40"),
    new Promise((_, reject) => {
      firebaseLoadTimer = setTimeout(() => reject(new Error("Firebase SDK timed out.")), 8000);
    })
  ]);
} catch (error) {
  console.error("Firebase SDK unavailable; using local-only mode:", error);
  firebaseServices = await import("./firebase-fallback.js?v=20261230-40");
} finally {
  clearTimeout(firebaseLoadTimer);
}
const {
  getPlayerName,
  setPlayerName,
  syncScoreToLeaderboard,
  fetchLeaderboard,
  clearLeaderboardEntries,
  listLeaderboardEntries,
  deleteLeaderboardEntry,
  checkCloudConnection,
  getMaintenanceStatus,
  subscribeMaintenanceStatus,
  setMaintenanceMode,
  signInEmail,
  signUpEmail,
  linkGoogleAccount,
  signInGoogle,
  finishGoogleRedirect,
  signOutAccount,
  resendVerificationEmail,
  subscribeAuthState,
  getAccountDisplayName,
  updateAccountDisplayName,
  readProgressBackup,
  writeProgressBackup,
  deleteProgressBackup,
  resetProgressBackup,
  getAccountDeletionStatus,
  deleteOwnAccount,
  signOutDeletedAccount,
  isMaintenanceOwner,
  firebaseAvailable
} = firebaseServices;

const cloudStatus = document.getElementById("cloud-status");
let cloudCheckSequence = 0;
async function updateCloudStatus() {
  const sequence = ++cloudCheckSequence;
  if (!firebaseAvailable) {
    cloudStatus.textContent = "Cloud: SDK unavailable";
    return;
  }
  if (!navigator.onLine) {
    cloudStatus.textContent = "Cloud: offline";
    return;
  }
  cloudStatus.textContent = "Cloud: checking";
  let timer;
  try {
    await Promise.race([
      checkCloudConnection(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Cloud check timed out.")), 10000); })
    ]);
    if (sequence === cloudCheckSequence) cloudStatus.textContent = "Firestore: connected";
  } catch (error) {
    console.warn("Firestore connection check failed:", error);
    if (sequence === cloudCheckSequence) cloudStatus.textContent = "Firestore: unavailable";
  } finally {
    clearTimeout(timer);
  }
}
window.addEventListener("online", updateCloudStatus);
window.addEventListener("offline", updateCloudStatus);
document.addEventListener("visibilitychange", () => { if (!document.hidden) updateCloudStatus(); });
updateCloudStatus();

const GAME_KEYS = ["wordsmith", "links", "mini", "midi", "daily", "atlas"];
const GAME_NAMES = {
  wordsmith: "Wordsmith",
  links: "Links",
  mini: "The Mini",
  midi: "The Midi",
  daily: "Daily Crossword",
  atlas: "Atlas"
};
const EVIL_GAME_NAMES = {
  wordsmith: "Absurdle",
  links: "Unlinked",
  mini: "Recalled",
  midi: "Recant",
  daily: "Rewrite",
  atlas: "Unknown"
};

function detectInitialEvilMode() {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "evil") return true;
    if (window.location.hostname.startsWith("evil.")) return true;
  } catch (_) {}
  return false;
}

function readMercyPref() {
  try {
    return localStorage.getItem("dc_evil_mercy") === "1";
  } catch (_) {
    return false;
  }
}

let evilMode = detectInitialEvilMode();
let mercyMode = readMercyPref();

export function isEvilMode() {
  return evilMode;
}

export function isMercyMode() {
  return mercyMode;
}

function modePrefix() {
  return evilMode ? "dc_evil_" : "dc_";
}

function modeKey(part, dateStr = activeDate) {
  return `${modePrefix()}${part}_${dateStr}`;
}

function activeGameLabel(key) {
  return (evilMode ? EVIL_GAME_NAMES[key] : GAME_NAMES[key]) || key;
}

function streakDebtStorageKey(scope = saveScope) {
  return `dc_evil_streak_debt_v1:${scope}`;
}

function readStreakDebt(scope = saveScope) {
  try {
    const parsed = JSON.parse(localStorage.getItem(streakDebtStorageKey(scope)) || "null");
    if (parsed && typeof parsed === "object") {
      return {
        debt: Math.max(0, Number(parsed.debt) || 0),
        lastCheckedDate: typeof parsed.lastCheckedDate === "string" ? parsed.lastCheckedDate : null,
        lastClearedDate: typeof parsed.lastClearedDate === "string" ? parsed.lastClearedDate : null
      };
    }
  } catch (_) {}
  return { debt: 0, lastCheckedDate: null, lastClearedDate: null };
}

function writeStreakDebt(state, scope = saveScope) {
  try {
    localStorage.setItem(streakDebtStorageKey(scope), JSON.stringify(state));
  } catch (_) {}
}

function calendarDaysBetween(fromDate, toDate) {
  if (!fromDate || !toDate || fromDate >= toDate) return 0;
  const a = Date.parse(`${fromDate}T00:00:00Z`);
  const b = Date.parse(`${toDate}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86400000));
}

function updateEvilDebtForToday(today = losAngelesToday()) {
  const st = readStreakDebt();
  if (st.lastCheckedDate && st.lastCheckedDate < today) {
    const missed = calendarDaysBetween(st.lastCheckedDate, today);
    const hadClearOnLast = st.lastClearedDate === st.lastCheckedDate;
    const added = Math.max(0, missed - (hadClearOnLast ? 1 : 0));
    if (added > 0) st.debt += added;
  }
  st.lastCheckedDate = today;
  writeStreakDebt(st);
  return st;
}

function applyEvilDebtClear(dateStr, solvedCount) {
  if (!evilMode || solvedCount <= 0) return readStreakDebt();
  const st = readStreakDebt();
  if (st.lastClearedDate !== dateStr) {
    const reduction = solvedCount >= GAME_KEYS.length ? 2 : 1;
    st.debt = Math.max(0, st.debt - reduction);
    st.lastClearedDate = dateStr;
    st.lastCheckedDate = st.lastCheckedDate || dateStr;
    writeStreakDebt(st);
  }
  return st;
}

function applyModeUI() {
  document.body.classList.toggle("evil-mode", evilMode);
  document.body.dataset.mode = evilMode ? "evil" : "normal";

  const logo = document.getElementById("app-logo");
  const title = document.getElementById("app-title");
  const subtitle = document.getElementById("app-subtitle");
  if (logo) logo.textContent = evilMode ? "😈" : "🐞";
  if (title) title.textContent = evilMode ? "the evil bitty" : "the itty bitty";
  if (subtitle) subtitle.textContent = evilMode ? "Adversarial edition. Trust nothing." : "Daily puzzles, little wins.";

  const evilBtn = document.getElementById("btn-evil-mode");
  const evilLabel = document.getElementById("evil-mode-label");
  const mercyBtn = document.getElementById("btn-mercy-mode");
  const mercyLabel = document.getElementById("mercy-mode-label");
  const copyFullDayBtn = document.getElementById("btn-copy-full-day");
  const evilRulesBtn = document.getElementById("btn-evil-rules");
  const evilBadge = document.getElementById("evil-mode-badge");
  const debtBadge = document.getElementById("evil-debt-badge");

  if (evilBtn) evilBtn.setAttribute("aria-pressed", String(evilMode));
  if (evilLabel) evilLabel.textContent = evilMode ? "Normal Mode" : "Evil Bitty";
  if (evilBadge) evilBadge.classList.toggle("hidden", !evilMode);
  if (mercyBtn) {
    mercyBtn.classList.toggle("hidden", !evilMode);
    mercyBtn.setAttribute("aria-pressed", String(mercyMode));
  }
  if (mercyLabel) mercyLabel.textContent = mercyMode ? "Mercy: On" : "Mercy: Off";
  if (copyFullDayBtn) copyFullDayBtn.classList.toggle("hidden", !evilMode);
  if (evilRulesBtn) evilRulesBtn.classList.toggle("hidden", !evilMode);
  if (debtBadge) {
    if (evilMode) {
      const debtState = updateEvilDebtForToday();
      debtBadge.textContent = `Debt: ${debtState.debt}`;
      debtBadge.classList.remove("hidden");
    } else {
      debtBadge.classList.add("hidden");
    }
  }

  document.querySelectorAll("#game-tabs .tab").forEach(tab => {
    const key = tab.dataset.game;
    const badge = document.getElementById(`badge-${key}`);
    const label = activeGameLabel(key);
    tab.firstChild.textContent = `${label} `;
    if (badge && !tab.contains(badge)) tab.appendChild(badge);
  });
  const picker = document.getElementById("game-picker");
  if (picker) {
    for (const opt of picker.options) {
      if (GAME_KEYS.includes(opt.value)) {
        opt.textContent = opt.value === "daily" && !evilMode ? "Daily Crossword" : activeGameLabel(opt.value);
      }
    }
  }
}

// SHA-256 hex digest of your admin passcode.
const ADMIN_PASSCODE_SHA256 = "c8c8221f11473a726d4d599f07b5aeec723fd7d3165f886fb12f037076be6b59";
const ADMIN_SESSION_KEY = "dc_admin_unlocked_v1";
const ADMIN_LOCK_KEY = "dc_admin_lock_v1";
const MAX_ADMIN_ATTEMPTS = 4;
const LOCKOUT_MS = 5 * 60 * 1000;

let puzzleData = null;
let activeDate = null;
let activeTab = "wordsmith";
let saveScope = "guest";
let identityReady = false;
let automaticBackup = null;
let selectedLeaderboardRow = null;
let latestMaintenance = { enabled: false, message: "We're tuning up puzzles and systems. Back shortly!" };
const mountedTabs = new Set();
const editionCache = new Map();
let editionLoadSequence = 0;
let failedEdition = null;

try {
  latestMaintenance = JSON.parse(localStorage.getItem("dc_local_maintenance") || "null") || latestMaintenance;
} catch (_) {}

async function sha256Hex(input) {
  const buf = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

function isAdminSessionUnlocked() {
  try {
    return isMaintenanceOwner() && sessionStorage.getItem(ADMIN_SESSION_KEY) === ADMIN_PASSCODE_SHA256;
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
  const welcomeDialog = document.getElementById("modal-welcome");

  if (msgEl) msgEl.textContent = msg;
  if (isEnabled && !unlocked && welcomeDialog?.open) closeModalSafe(welcomeDialog);
  if (screen) {
    // Visitors see the maintenance lock screen; an unlocked Admin can still use & toggle the site
    screen.classList.toggle("hidden", !(isEnabled && !unlocked));
  }
  document.body.classList.toggle("maintenance-active", isEnabled && !unlocked);
  for (const child of document.body.children) {
    const authDialogOpen = child.matches?.("dialog#modal-profile[open], dialog#modal-welcome[open]");
    if (child !== screen) child.inert = isEnabled && !unlocked && !authDialogOpen;
  }
  delete document.documentElement.dataset.maintenanceBoot;
  if (!isEnabled && !identityReady && currentAuthIdentity !== null && !welcomeDialog?.open) {
    openModalSafe(welcomeDialog);
  }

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

export function reportGameStorageError(error) {
  console.error("Could not read or save puzzle progress:", error);
  const alert = document.getElementById("save-alert");
  alert.textContent = "This browser could not read or save puzzle progress. Your changes may be lost on reload. Check browser storage and available space.";
  alert.classList.remove("hidden");
}

export function saveGameState(key, state) {
  try {
    const previous = localStorage.getItem(key);
    const value = JSON.stringify(state);
    localStorage.setItem(key, value);
    if (!evilMode && identityReady && activeDate && key.startsWith(`dc_save_v1:${saveScope}:dc_`) &&
        !key.includes(":dc_evil_") && key.endsWith(`_${activeDate}`) && isSignificantSaveChange(key, previous, value)) {
      automaticBackup?.changed();
    }
    return true;
  } catch (error) {
    reportGameStorageError(error);
    return false;
  }
}

export function shareResultText(text) {
  const dialog = document.getElementById("modal-share-fallback");
  const field = document.getElementById("share-fallback-text");
  field.value = text;
  document.getElementById("share-fallback-status").textContent = "";
  if (!dialog.open) openModalSafe(dialog);
  field.focus();
  field.select();
}

export function getSavedResults(dateStr) {
  if (!dateStr) return {};
  let raw = {};
  try {
    raw = JSON.parse(localStorage.getItem(playerSaveKey(saveScope, modeKey("results", dateStr))) || "{}");
  } catch (error) {
    reportGameStorageError(error);
    return {};
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const clean = {};
  for (const [k, v] of Object.entries(raw)) {
    if (isResultAuthentic(dateStr, k, v)) clean[k] = v;
  }
  return clean;
}

function getAllRecordedDates() {
  const dates = new Set();
  for (const dateStr of resultDates(localStorage, saveScope, evilMode ? "evil" : "normal")) {
    if (isValidDateString(dateStr)) dates.add(dateStr);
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

function losAngelesToday() {
  const parts = new Map(new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date()).map(part => [part.type, part.value]));
  return `${parts.get("year")}-${parts.get("month")}-${parts.get("day")}`;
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
        g.streak = g.lastResultDate && prevCalendarDay(dStr) === g.lastResultDate
          ? g.streak + 1
          : 1;
        g.lastResultDate = dStr;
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
        g.lastResultDate = dStr;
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
    const latest = sorted[sorted.length - 1];
    const today = losAngelesToday();
    if (latest === today || latest === prevCalendarDay(today)) {
      let cursor = latest;
      while (anySolvedDays.has(cursor)) {
        currentDailyStreak++;
        cursor = prevCalendarDay(cursor);
      }
    }
  }
  const yesterday = prevCalendarDay(losAngelesToday());
  GAME_KEYS.forEach(k => {
    const game = perGame[k];
    if (game.lastResultDate && game.lastResultDate < yesterday) game.streak = 0;
    delete game.lastResultDate;
  });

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

function computeEvilMultiplier(baseMult, results, isMercy) {
  const hostility = isMercy ? 1.0 : 1.25;
  const dock = Number(results?.daily?.backslideDock || 0);
  return Math.min(3.0, Math.max(0.5, Number((baseMult * hostility - dock).toFixed(2))));
}

function computeTotalPoints(gameResults, multiplier = 1.0, isEvil = evilMode) {
  let baseScore = 0;
  if (isEvil) {
    if (gameResults.wordsmith?.solved) baseScore += Math.max(75, 175 - gameResults.wordsmith.guesses * 12);
    if (gameResults.links?.solved) baseScore += Math.max(75, 165 - gameResults.links.mistakes * 18);
    if (gameResults.mini?.solved) baseScore += Math.max(75, 175 - Math.floor(gameResults.mini.seconds / 4));
    if (gameResults.midi?.solved) baseScore += Math.max(100, 225 - Math.floor(gameResults.midi.seconds / 8));
    if (gameResults.daily?.solved) baseScore += Math.max(125, 325 - Math.floor(gameResults.daily.seconds / 12));
    if (gameResults.atlas?.solved) baseScore += Math.max(75, 175 - gameResults.atlas.guesses * 8);
    if (GAME_KEYS.every(k => gameResults[k]?.solved)) baseScore += 150;
  } else {
    if (gameResults.wordsmith?.solved) baseScore += Math.max(50, 160 - gameResults.wordsmith.guesses * 15);
    if (gameResults.links?.solved) baseScore += Math.max(60, 150 - gameResults.links.mistakes * 20);
    if (gameResults.mini?.solved) baseScore += Math.max(50, 150 - Math.floor(gameResults.mini.seconds / 3));
    if (gameResults.midi?.solved) baseScore += Math.max(75, 200 - Math.floor(gameResults.midi.seconds / 6));
    if (gameResults.daily?.solved) baseScore += Math.max(100, 300 - Math.floor(gameResults.daily.seconds / 10));
    if (gameResults.atlas?.solved) baseScore += Math.max(50, 160 - gameResults.atlas.guesses * 12);
  }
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

  const cards = formatGameScorecards(dateStr, res);
  if (cards.length) lines.push("", cards.join("\n\n"));
  else lines.push("• No completed puzzles recorded yet");
  return lines.join("\n");
}

export async function recordGameResult(gameKey, resultObj) {
  if (!activeDate || !GAME_KEYS.includes(gameKey) || !resultObj || resultObj.revealed) return;
  const boundedNumber = (value, min, max, fallback) => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
  };
  const cleanObj = {
    solved: Boolean(resultObj.solved),
    revealed: false,
    ...(resultObj.guesses !== undefined ? { guesses: boundedNumber(resultObj.guesses, 1, gameKey === "atlas" ? 1000 : 20, 1) } : {}),
    ...(resultObj.mistakes !== undefined ? { mistakes: boundedNumber(resultObj.mistakes, 0, 4, 0) } : {}),
    ...(resultObj.seconds !== undefined ? { seconds: boundedNumber(resultObj.seconds, 1, Number.MAX_SAFE_INTEGER, 1) } : {}),
    ...(resultObj.backslideDock !== undefined ? { backslideDock: boundedNumber(resultObj.backslideDock, 0, 0.5, 0) } : {}),
    ...(resultObj.gaslit !== undefined ? { gaslit: Boolean(resultObj.gaslit) } : {}),
    ...(cleanShareGrid(resultObj.share) ? { share: cleanShareGrid(resultObj.share) } : {})
  };
  cleanObj.sig = computeSignature(activeDate, gameKey, cleanObj);

  const current = getSavedResults(activeDate);
  current[gameKey] = cleanObj;
  const savedLocally = saveGameState(playerSaveKey(saveScope, modeKey("results", activeDate)), current);
  updateBadges();
  if (evilMode) {
    const solvedCount = GAME_KEYS.filter(k => current[k]?.solved).length;
    if (solvedCount > 0) {
      const debtState = applyEvilDebtClear(activeDate, solvedCount);
      const debtBadge = document.getElementById("evil-debt-badge");
      if (debtBadge) debtBadge.textContent = `Debt: ${debtState.debt}`;
    }
  }
  const baseMult = puzzleData?.difficulty?.multiplier || 1.0;
  const mult = evilMode ? computeEvilMultiplier(baseMult, current, mercyMode) : baseMult;
  const dnf = evilMode && GAME_KEYS.some(k => current[k] && !current[k].solved);
  const gaslit = evilMode && GAME_KEYS.some(k => Boolean(current[k]?.gaslit));
  try {
    if (!await syncScoreToLeaderboard(activeDate, current, mult, {
      mode: evilMode ? "evil" : "normal",
      mercyMode,
      dnf,
      gaslit
    })) {
      showToast(savedLocally ? "Score saved on this device only; cloud leaderboard sync failed." : "Score could not be saved locally or to the cloud.");
    }
  } catch (error) {
    console.error("Could not submit score:", error);
    showToast(savedLocally ? "Score saved on this device only; account changed before sync." : "Score could not be saved locally; account changed before cloud sync.");
  }
}

function updateBadges() {
  const res = getSavedResults(activeDate);
  GAME_KEYS.forEach(k => {
    const badge = document.getElementById(`badge-${k}`);
    if (badge) badge.textContent = res[k]?.solved ? "✅" : (res[k] ? "💀" : "");
  });
}

function mountTab(gameKey) {
  if (!identityReady || !puzzleData || mountedTabs.has(gameKey)) return;
  const el = document.getElementById(`view-${gameKey}`);
  const isEvil = typeof evilMode !== "undefined" && Boolean(evilMode);
  const modeOpts = {
    evilMode: isEvil,
    mercyMode: typeof mercyMode !== "undefined" && Boolean(mercyMode)
  };
  const activePuzzles = isEvil && puzzleData.evil ? puzzleData.evil : puzzleData;
  const keyFor = (part, fallbackPrefix) => (typeof modeKey === "function" ? modeKey(part, activeDate) : `${fallbackPrefix}_${activeDate}`);
  try {
    if (gameKey === "wordsmith") initWordsmith(el, activePuzzles.wordsmith, activeDate, playerSaveKey(saveScope, keyFor("ws", "dc_ws")), modeOpts);
    else if (gameKey === "links") initLinks(el, activePuzzles.links, activeDate, playerSaveKey(saveScope, keyFor("links", "dc_links")), modeOpts);
    else if (gameKey === "mini") initCrossword(el, activePuzzles.crosswords.mini, "mini", activeDate, playerSaveKey(saveScope, keyFor("cw_mini", "dc_cw_mini")), modeOpts);
    else if (gameKey === "midi") initCrossword(el, activePuzzles.crosswords.midi, "midi", activeDate, playerSaveKey(saveScope, keyFor("cw_midi", "dc_cw_midi")), modeOpts);
    else if (gameKey === "daily") initCrossword(el, activePuzzles.crosswords.daily, "daily", activeDate, playerSaveKey(saveScope, keyFor("cw_daily", "dc_cw_daily")), modeOpts);
    else if (gameKey === "atlas") initAtlas(el, activePuzzles.atlas, activeDate, playerSaveKey(saveScope, keyFor("atlas", "dc_atlas")), modeOpts);
    else return;
    mountedTabs.add(gameKey);
  } catch (error) {
    console.error(`Could not load ${gameKey}:`, error);
    el._wordsmithAbortCtrl?.abort();
    el._atlasAbortCtrl?.abort();
    el._abortCtrl?.abort();
    clearInterval(el._timer);
    delete el._flushCrossword;
    const message = document.createElement("p");
    message.textContent = "This puzzle could not load. Try again or reload the page.";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "btn-secondary";
    retry.textContent = "Try again";
    retry.addEventListener("click", () => mountTab(gameKey));
    const card = document.createElement("div");
    card.className = "game-card game-load-error";
    card.append(message, retry);
    el.replaceChildren(card);
  }
}

function unmountPlayerGames(flush = true) {
  for (const key of GAME_KEYS) {
    const el = document.getElementById(`view-${key}`);
    if (flush) el._flushCrossword?.();
    delete el._flushCrossword;
    el._wordsmithAbortCtrl?.abort();
    el._atlasAbortCtrl?.abort();
    el._abortCtrl?.abort();
    clearInterval(el._timer);
    clearInterval(el._evilTimer);
    el.replaceChildren();
  }
  mountedTabs.clear();
}

function refreshPlayerGames() {
  unmountPlayerGames();
  updateBadges();
  mountTab(activeTab);
}

function flushCrosswords() {
  for (const key of ["mini", "midi", "daily"]) {
    document.getElementById(`view-${key}`)._flushCrossword?.();
  }
}

function isValidDateString(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isValidEdition(data) {
  if (!data || !isValidDateString(data.date)) return false;
  if (!/^[A-Z]{5}$/.test(data.wordsmith?.answer || "")) return false;
  const categories = data.links?.categories;
  if (
    !Array.isArray(categories) ||
    categories.length !== 4 ||
    categories.some(category => !Array.isArray(category.words) || category.words.length !== 4)
  ) return false;
  const linksWords = categories.flatMap(category => category.words);
  if (new Set(linksWords).size !== 16) return false;
  const countries = data.atlas?.countries;
  if (
    !Array.isArray(countries) ||
    !data.atlas?.target?.code ||
    !countries.some(country => country.code === data.atlas.target.code)
  ) return false;
  return ["mini", "midi", "daily"].every(mode => {
    const crossword = data.crosswords?.[mode];
    return crossword &&
      Number.isInteger(crossword.size) &&
      Array.isArray(crossword.grid) &&
      crossword.grid.length === crossword.size &&
      crossword.grid.every(row => typeof row === "string" && row.length === crossword.size) &&
      Array.isArray(crossword.across) &&
      Array.isArray(crossword.down);
  });
}

async function loadEdition(dateOverride = null, forceFresh = false) {
  if (dateOverride && !/^\d{4}-\d{2}-\d{2}$/.test(dateOverride)) {
    showToast("Choose a valid archive date.");
    return;
  }
  const loadSequence = ++editionLoadSequence;
  const cacheKey = dateOverride || "latest";
  let data = forceFresh ? null : editionCache.get(cacheKey);

  if (!data) {
    document.getElementById("edition-load-message").textContent = "Loading puzzles…";
    document.getElementById("edition-load-status").classList.remove("hidden");
    document.getElementById("retry-edition-load").classList.add("hidden");
    const bust = forceFresh ? Date.now() : Math.floor(Date.now() / 60000);
    const path = dateOverride ? `data/archive/${dateOverride}.json?v=${bust}` : `data/daily.json?v=${bust}`;
    try {
      const resp = await fetch(path);
      if (!resp.ok) {
        if (loadSequence !== editionLoadSequence) return;
        console.error(`Could not load puzzle edition: HTTP ${resp.status}`);
        if (activeDate) document.getElementById("archive-picker").value = activeDate;
        showEditionLoadError(dateOverride, dateOverride && resp.status === 404
          ? "This archived edition could not be found."
          : "Puzzles could not be loaded. Check your connection and try again.");
        return;
      }
      data = await resp.json();
    } catch (error) {
      if (loadSequence !== editionLoadSequence) return;
      console.error("Could not load puzzle edition:", error);
      if (activeDate) document.getElementById("archive-picker").value = activeDate;
      showEditionLoadError(dateOverride, "Could not load puzzles. Check your connection and try again.");
      return;
    }
    if (loadSequence !== editionLoadSequence) return;
  }

  if (loadSequence !== editionLoadSequence) return;
  if (!isValidEdition(data) || (dateOverride && data.date !== dateOverride)) {
    showEditionLoadError(dateOverride, "This edition is incomplete and cannot be loaded.");
    return;
  }
  if (activeDate && data.date !== activeDate && identityReady) {
    flushCrosswords();
    if (!await flushAutomaticBackup()) showToast("Cloud backup was not confirmed. Previous progress remains on this device.");
    if (loadSequence !== editionLoadSequence) return;
  }
  document.getElementById("edition-load-status").classList.add("hidden");
  editionCache.set(cacheKey, data);
  editionCache.set(data.date, data);
  puzzleData = data;
  activeDate = puzzleData.date;
  document.getElementById("admin-entry-list").replaceChildren();
  document.getElementById("admin-clear-status").textContent = "";
  mountedTabs.clear();

  document.getElementById("edition-date").textContent = `Edition: ${activeDate}`;
  const diff = puzzleData.difficulty || { level: 2, label: "Standard", multiplier: 1.0 };
  const diffEl = document.getElementById("difficulty-badge");
  diffEl.textContent = `${diff.label} (${diff.multiplier}× Pts)`;
  diffEl.className = `diff-pill diff-${diff.level}`;

  document.getElementById("archive-picker").value = activeDate;
  updateBadges();

  mountTab(activeTab);
  setAutomaticBackupContext();
  if (document.getElementById("modal-admin").open) renderAdminPanel();
}

function showEditionLoadError(date, message) {
  failedEdition = date;
  document.getElementById("edition-load-message").textContent = message;
  document.getElementById("edition-load-status").classList.remove("hidden");
  document.getElementById("retry-edition-load").classList.remove("hidden");
}

document.getElementById("retry-edition-load").addEventListener("click", () => loadEdition(failedEdition, true));

// Tab Navigation
const gamePicker = document.getElementById("game-picker");
function activateGame(gameKey) {
  if (!GAME_KEYS.includes(gameKey)) return;
  activeTab = gameKey;
  document.querySelectorAll(".tab").forEach(tab => {
    const active = tab.dataset.game === activeTab;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-pressed", active ? "true" : "false");
  });
  document.querySelectorAll(".game-view").forEach(view => {
    view.classList.toggle("active", view.id === `view-${activeTab}`);
  });
  if (gamePicker) gamePicker.value = activeTab;
  mountTab(activeTab);
}

document.getElementById("game-tabs").addEventListener("click", (e) => {
  const btn = e.target.closest(".tab");
  if (!btn) return;
  activateGame(btn.dataset.game);
});
gamePicker?.addEventListener("change", () => activateGame(gamePicker.value));

const palettePicker = document.getElementById("color-palette");
const paletteOptions = new Set(["ladybug", "ocean", "sage", "lavender"]);
const savedPalette = document.body.dataset.palette || "ladybug";
palettePicker.value = paletteOptions.has(savedPalette) ? savedPalette : "ladybug";
palettePicker.addEventListener("change", () => {
  const palette = paletteOptions.has(palettePicker.value) ? palettePicker.value : "ladybug";
  if (palette === "ladybug") delete document.body.dataset.palette;
  else document.body.dataset.palette = palette;
  try {
    localStorage.setItem("dc_palette", palette);
  } catch (error) {
    console.error("Could not save the color palette:", error);
    showToast("Color palette could not be saved on this device.");
  }
});

// Theme Toggle
const themeBtn = document.getElementById("btn-theme");
function applyTheme(enabled) {
  document.body.classList.toggle("dark", enabled);
  themeBtn.classList.toggle("active-toggle", enabled);
  themeBtn.setAttribute("aria-pressed", enabled ? "true" : "false");
}
themeBtn.addEventListener("click", () => {
  const enabled = !document.body.classList.contains("dark");
  applyTheme(enabled);
  localStorage.setItem("dc_dark", enabled ? "1" : "0");
});
applyTheme(localStorage.getItem("dc_dark") === "1");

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
  if (latestMaintenance?.enabled) applyMaintenanceView();
}
function closeModalSafe(dialogEl) {
  if (!dialogEl) return;
  if (typeof dialogEl.close === "function") dialogEl.close();
  else dialogEl.removeAttribute("open");
}

document.getElementById("close-share-fallback").addEventListener("click", () => {
  closeModalSafe(document.getElementById("modal-share-fallback"));
});
document.getElementById("copy-share-fallback").addEventListener("click", async () => {
  const field = document.getElementById("share-fallback-text");
  const status = document.getElementById("share-fallback-status");
  field.focus();
  field.select();
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(field.value);
    } else if (!document.execCommand("copy")) {
      throw new Error("Copy command was rejected.");
    }
    status.textContent = "Scorecard copied.";
  } catch (error) {
    console.error("Could not copy scorecard:", error);
    status.textContent = "Copy didn't work automatically. Select the text above and use your device's copy command.";
  }
});

// Stats & Streaks Modal
const settingsModal = document.getElementById("modal-settings");
document.getElementById("btn-settings").addEventListener("click", () => openModalSafe(settingsModal));
document.getElementById("close-settings").addEventListener("click", () => closeModalSafe(settingsModal));
document.getElementById("report-game").addEventListener("click", event => {
  const game = GAME_NAMES[activeTab];
  const date = activeDate || "Unknown";
  const subject = `Game report: ${game} (${date})`;
  const body = [
    `Game: ${game}`,
    `Edition: ${date}`,
    "",
    "What happened?",
    "",
    "Steps to reproduce:",
    "",
    "Device and browser (optional):",
    "",
    "Please do not include passwords or sensitive information."
  ].join("\r\n");
  event.currentTarget.href = `mailto:soocledevcorp@googlegroups.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
});
for (const [id, source] of [["btn-import-legacy", "legacy"], ["btn-import-guest", "guest"]]) {
  document.getElementById(id).addEventListener("click", () => {
    if (source === "guest" && saveScope === "guest") {
      showToast("Sign in to an account before importing guest saves.");
      return;
    }
    if (!confirm("Copy saves from this device into the current profile? Games with existing saves or results are skipped. Older saves can belong to another person on this device.")) return;
    try {
      flushCrosswords();
      const count = importSaves(localStorage, source, saveScope);
      refreshPlayerGames();
      if (count) automaticBackup?.changed();
      showToast(`Imported saves from ${count} edition${count === 1 ? "" : "s"}; existing game progress was left unchanged.`);
    } catch (error) {
      console.error("Could not import saves:", error);
      showToast("Could not import all saves. Existing source saves were not removed.");
    }
  });
}
document.getElementById("btn-clear-local-data").addEventListener("click", () => {
  if (!confirm("Clear game saves, scores, names and settings on this device? This cannot be undone. Your Firebase account and cloud leaderboard entries will not be deleted.")) return;
  try {
    clearLocalGameData(localStorage);
    for (const key of ["mini", "midi", "daily"]) {
      const el = document.getElementById(`view-${key}`);
      el._abortCtrl?.abort();
      clearInterval(el._timer);
      delete el._flushCrossword;
    }
    location.reload();
  } catch (error) {
    console.error("Could not clear local game data:", error);
    showToast("Could not clear all local data. Check your browser storage settings.");
  }
});
const statsModal = document.getElementById("modal-stats");
document.getElementById("close-stats").addEventListener("click", () => closeModalSafe(statsModal));
document.getElementById("btn-stats").addEventListener("click", () => {
  renderStatsModal();
  openModalSafe(statsModal);
});

// Profile Modal
const profileModal = document.getElementById("modal-profile");
const welcomeModal = document.getElementById("modal-welcome");
const welcomeForm = document.getElementById("welcome-form");
const welcomeEmailInput = document.getElementById("welcome-email");
const welcomePasswordInput = document.getElementById("welcome-password");
const welcomeMessage = document.getElementById("welcome-message");
document.getElementById("profile-label").textContent = getPlayerName();
const emailInput = document.getElementById("input-email");
const passwordInput = document.getElementById("input-password");
const authMessage = document.getElementById("auth-message");
const authStatus = document.getElementById("auth-status");
const profileHeading = document.getElementById("profile-heading");
const profileNameSection = document.getElementById("profile-name-section");
const profileNameDescription = document.getElementById("profile-name-description");
const usernameInput = document.getElementById("input-username");
const saveProfileBtn = document.getElementById("save-profile");
const retryProfileBtn = document.getElementById("retry-profile-load");
const accountFields = document.getElementById("account-fields");
const signOutButton = document.getElementById("btn-sign-out");
const backupButton = document.getElementById("btn-backup-progress");
const restoreButton = document.getElementById("btn-restore-progress");
const deleteBackupButton = document.getElementById("btn-delete-progress");
const backupStatus = document.getElementById("progress-backup-status");
const deleteAccountSection = document.getElementById("delete-account-section");
const checkAccountDeletionButton = document.getElementById("check-account-deletion");
const deleteAccountMethods = document.getElementById("delete-account-methods");
const deletePassword = document.getElementById("delete-account-password");
const deletePasswordLabel = document.getElementById("delete-password-label");
const deleteWithPassword = document.getElementById("delete-with-password");
const deleteWithGoogle = document.getElementById("delete-with-google");
const deleteAccountStatus = document.getElementById("delete-account-status");
let currentAuthUser = null;
let currentAuthIdentity = null;
let profileLoadSequence = 0;
let profileNameState = "guest";
let automaticBackupState = "empty";

automaticBackup = createAutomaticBackup({
  storage: localStorage,
  read: readProgressBackup,
  write: writeProgressBackup,
  isOnline: () => navigator.onLine,
  onRestore: () => {
    unmountPlayerGames(false);
    updateBadges();
    mountTab(activeTab);
    showToast("Cloud progress restored for this edition.");
  },
  onStatus: status => {
    automaticBackupState = status;
    const messages = {
      checking: "Checking cloud progress…",
      pending: "Changes are waiting to back up.",
      saved: "Progress is backed up.",
      empty: "No progress to back up yet.",
      offline: "Offline: progress is saved on this device and will retry.",
      error: "Cloud backup failed. Progress remains on this device; retry when connected.",
      conflict: "Cloud and device progress differ. Automatic backup paused to protect both; review Profile backup options.",
      paused: "Cloud backup deleted. New progress will be backed up again."
    };
    const message = messages[status];
    document.getElementById("auto-backup-status").textContent = message;
    const alert = document.getElementById("auto-backup-alert");
    alert.textContent = message;
    alert.classList.toggle("hidden", !["offline", "error", "conflict"].includes(status));
  }
});

function setAutomaticBackupContext(waitForChange = false) {
  const user = currentAuthUser;
  automaticBackup.select(!evilMode && firebaseAvailable && identityReady ? user?.uid : null, saveScope, activeDate, waitForChange);
}
window.addEventListener("online", () => automaticBackup.retry());
document.addEventListener("visibilitychange", () => {
  if (document.hidden && automaticBackupState === "pending") void automaticBackup.flush();
});

async function flushAutomaticBackup() {
  let timer;
  await Promise.race([
    automaticBackup.flush(),
    new Promise(resolve => { timer = setTimeout(resolve, 5000); })
  ]).finally(() => clearTimeout(timer));
  return ["saved", "empty"].includes(automaticBackupState);
}

checkAccountDeletionButton.addEventListener("click", async () => {
  const user = currentAuthUser;
  if (!user || user.isAnonymous) return;
  checkAccountDeletionButton.disabled = true;
  deleteAccountMethods.classList.add("hidden");
  deleteAccountStatus.textContent = "Checking account deletion availability…";
  try {
    const enabled = await getAccountDeletionStatus();
    if (currentAuthUser?.uid !== user.uid) throw new Error("The signed-in account changed.");
    if (!enabled) {
      deleteAccountStatus.textContent = "Account deletion is not available yet. Contact support for assistance.";
      return;
    }
    const hasPassword = user.providerData?.some(provider => provider.providerId === "password");
    const hasGoogle = user.providerData?.some(provider => provider.providerId === "google.com");
    deletePasswordLabel.classList.toggle("hidden", !hasPassword);
    deleteWithPassword.classList.toggle("hidden", !hasPassword);
    deleteWithGoogle.classList.toggle("hidden", !hasGoogle);
    if (!hasPassword && !hasGoogle) {
      deleteAccountStatus.textContent = "No supported sign-in method is available. Contact support.";
      return;
    }
    deleteAccountStatus.textContent = "Reauthenticate using one of your linked sign-in methods.";
    deleteAccountMethods.classList.remove("hidden");
  } catch (error) {
    console.error("Could not check account deletion availability:", error);
    deleteAccountStatus.textContent = "Could not check availability. Check your connection or contact support.";
  } finally {
    checkAccountDeletionButton.disabled = false;
  }
});

async function handleAccountDeletion(provider) {
  const user = currentAuthUser;
  if (!user || user.isAnonymous) return;
  if (!confirm("Permanently delete your account, cloud profile, backups and leaderboard entries linked to your account ID? Some older unlinked entries may remain; contact support for help. Retained system backups may expire later. This cannot be undone.")) return;
  const scope = playerScope(user);
  const uid = user.uid;
  const password = deletePassword.value;
  deleteWithPassword.disabled = true;
  deleteWithGoogle.disabled = true;
  checkAccountDeletionButton.disabled = true;
  deleteAccountStatus.textContent = "Reauthenticating and deleting your account. This may take several minutes…";
  try {
    await deleteOwnAccount(provider, password, uid);
    let cleanupFailed = false;
    try {
      if (saveScope === scope) unmountPlayerGames(false);
      clearPlayerScope(localStorage, scope, uid);
    } catch (error) {
      console.error("Could not clear the deleted account's local data:", error);
      cleanupFailed = true;
    }
    try {
      await signOutDeletedAccount(uid);
    } catch (error) {
      console.error("Could not sign out the deleted account:", error);
      cleanupFailed = true;
    }
    if (cleanupFailed) {
      const alert = document.getElementById("save-alert");
      alert.textContent = "Your cloud account was deleted, but local cleanup or sign-out failed. Sign out and clear this device's game data.";
      alert.classList.remove("hidden");
    }
    deleteAccountStatus.textContent = "Account deleted.";
    showToast(cleanupFailed ? "Account deleted; check the local cleanup warning." : "Account deleted. Local account saves were cleared.");
  } catch (error) {
    console.error("Could not confirm account deletion:", error);
    deleteAccountStatus.textContent = error?.code === "auth/invalid-credential" || error?.code === "auth/wrong-password"
      ? "Reauthentication failed. Check your sign-in details."
      : "Deletion could not be confirmed. Sign in again and retry, or contact support.";
  } finally {
    deletePassword.value = "";
    deleteWithPassword.disabled = false;
    deleteWithGoogle.disabled = false;
    checkAccountDeletionButton.disabled = false;
  }
}
deleteWithPassword.addEventListener("click", () => handleAccountDeletion("password"));
deleteWithGoogle.addEventListener("click", () => handleAccountDeletion("google"));

async function handleProgressBackup(action) {
  const user = currentAuthUser;
  const date = activeDate;
  const scope = saveScope;
  if (!user || user.isAnonymous || !date) {
    backupStatus.textContent = "Sign in and select an edition first.";
    return;
  }
  backupButton.disabled = true;
  restoreButton.disabled = true;
  deleteBackupButton.disabled = true;
  backupStatus.textContent = "Checking cloud backup…";
  automaticBackup.select(null);
  let waitForChange = false;
  try {
    let timer;
    await Promise.race([
      automaticBackup.waitForIdle(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Automatic backup is still running. Try again shortly.")), 5000);
      })
    ]).finally(() => clearTimeout(timer));
    if (currentAuthUser?.uid !== user.uid || activeDate !== date || saveScope !== scope) {
      throw new Error("Account or selected edition changed. Try again.");
    }
    flushCrosswords();
    const local = readEditionSaves(localStorage, scope, date);
    if (action === "restore" && Object.keys(local).length) throw new Error("This edition already has local progress. Restore will not overwrite it.");
    if (action === "backup") validateEditionSaves(local, date);
    const backup = await readProgressBackup(user.uid, date);
    if (currentAuthUser?.uid !== user.uid || activeDate !== date || saveScope !== scope) {
      throw new Error("Account or selected edition changed. Try again.");
    }
    if (action === "restore") {
      if (!backup) throw new Error("No cloud backup exists for this edition.");
      if (!confirm(`Restore the ${date} backup to this device? Existing local progress will not be overwritten.`)) {
        backupStatus.textContent = "Restore cancelled.";
        return;
      }
      flushCrosswords();
      restoreEditionSaves(localStorage, scope, date, backup.saves);
      unmountPlayerGames(false);
      updateBadges();
      mountTab(activeTab);
      backupStatus.textContent = `Restored ${date} to this device.`;
    } else if (action === "delete") {
      if (!backup) throw new Error("No cloud backup exists for this edition.");
      if (!confirm(`Delete the ${date} cloud backup? Local saves, leaderboard entries and your account will remain. New progress will create another backup.`)) {
        backupStatus.textContent = "Deletion cancelled.";
        return;
      }
      await deleteProgressBackup(user.uid, date, backup.revision);
      backupStatus.textContent = `Deleted the ${date} cloud backup.`;
      waitForChange = true;
    } else {
      if (backup && !confirm(`Replace the existing ${date} cloud backup with this device's saves? This cannot be undone.`)) {
        backupStatus.textContent = "Backup cancelled.";
        return;
      }
      flushCrosswords();
      if (JSON.stringify(readEditionSaves(localStorage, scope, date)) !== JSON.stringify(local)) {
        throw new Error("Local progress changed while checking the backup. Try again.");
      }
      await writeProgressBackup(user.uid, date, local, backup?.revision ?? null);
      if (currentAuthUser?.uid !== user.uid || activeDate !== date) {
        throw new Error("Account or edition changed while saving. Check the original account before retrying.");
      }
      backupStatus.textContent = `Backed up ${date}.`;
    }
  } catch (error) {
    console.error("Could not manage progress backup:", error);
    backupStatus.textContent = error.message || "Could not access the cloud backup. Check your connection and try again.";
  } finally {
    backupButton.disabled = false;
    restoreButton.disabled = false;
    deleteBackupButton.disabled = false;
    setAutomaticBackupContext(waitForChange && currentAuthUser?.uid === user.uid && activeDate === date && saveScope === scope);
  }
}
backupButton.addEventListener("click", () => handleProgressBackup("backup"));
restoreButton.addEventListener("click", () => handleProgressBackup("restore"));
deleteBackupButton.addEventListener("click", () => handleProgressBackup("delete"));

function setProfileLabel(name) {
  const label = name && name !== "Anonymous" ? name : "Account";
  document.getElementById("profile-label").textContent = label;
  document.getElementById("btn-profile").setAttribute("aria-label", `Profile and account: ${label}`);
}

function showProfileNameState(state) {
  profileNameState = state;
  const signedIn = Boolean(currentAuthUser && !currentAuthUser.isAnonymous);
  accountFields.classList.toggle("hidden", signedIn);
  signOutButton.classList.toggle("hidden", !signedIn);
  deleteAccountSection.classList.toggle("hidden", !signedIn);
  profileNameSection.classList.toggle("hidden", !signedIn);
  document.getElementById("account-backup-section").classList.toggle("hidden", !signedIn);
  profileHeading.textContent = state === "missing" ? "Choose your display name" : "Profile and account";
  profileNameDescription.textContent = state === "loading"
    ? "Loading your saved display name…"
    : state === "missing"
      ? "Choose a respectful name other players will see on the leaderboard."
      : "Choose a respectful display name for the daily leaderboard.";
  usernameInput.disabled = state === "loading" || state === "error";
  saveProfileBtn.disabled = state === "loading" || state === "error";
  retryProfileBtn.classList.toggle("hidden", state !== "error");
}

async function loadAccountName(user) {
  const sequence = ++profileLoadSequence;
  showProfileNameState("loading");
  try {
    const name = await getAccountDisplayName(user);
    if (sequence !== profileLoadSequence || currentAuthUser?.uid !== user.uid) return;
    if (name) {
      setPlayerName(name);
      setProfileLabel(name);
      usernameInput.value = name;
      showProfileNameState("ready");
    } else {
      usernameInput.value = (user.displayName || "").trim().slice(0, 20);
      setProfileLabel("Choose name");
      showProfileNameState("missing");
      if (!latestMaintenance?.enabled) openModalSafe(profileModal);
    }
  } catch (error) {
    if (sequence !== profileLoadSequence || currentAuthUser?.uid !== user.uid) return;
    console.error("Could not load the account display name:", error);
    if (error?.code === "display-name/inappropriate") {
      setPlayerName("Anonymous");
      setProfileLabel("Choose name");
      usernameInput.value = "";
      showProfileNameState("missing");
      authMessage.textContent = "Please choose a different display name.";
      authMessage.classList.add("error");
      if (!latestMaintenance?.enabled) openModalSafe(profileModal);
      return;
    }
    showProfileNameState("error");
    authMessage.textContent = "Could not load your saved name. Check your connection and try again.";
    authMessage.classList.add("error");
    if (!latestMaintenance?.enabled) openModalSafe(profileModal);
  }
}

function showAuthError(error) {
  const messages = {
    "auth/invalid-email": "Enter a valid email address.",
    "auth/missing-email": "Enter your email address.",
    "auth/missing-password": "Enter your password.",
    "auth/weak-password": "Choose a password with at least 6 characters.",
    "auth/email-already-in-use": "That email already has an account. Sign in instead.",
    "auth/invalid-credential": "Email or password is incorrect.",
    "auth/invalid-login-credentials": "Email or password is incorrect.",
    "auth/user-not-found": "Email or password is incorrect.",
    "auth/wrong-password": "Email or password is incorrect.",
    "auth/user-disabled": "This account has been disabled. Contact the Firebase project administrator.",
    "auth/operation-not-allowed": "This sign-in method is disabled in Firebase Authentication settings.",
    "auth/unauthorized-domain": "This site domain is not authorized in Firebase Authentication settings.",
    "auth/popup-blocked": "Your browser blocked the Google sign-in window.",
    "auth/provider-already-linked": "Google is already linked to this account.",
    "auth/credential-already-in-use": "That Google account belongs to another account. No accounts were merged.",
    "auth/account-exists-with-different-credential": "An account already exists with another sign-in method. Sign in to it first and link Google.",
    "auth/popup-closed-by-user": "Google sign-in was closed before it finished.",
    "auth/cancelled-popup-request": "Another Google sign-in window is already open.",
    "auth/network-request-failed": "Could not reach Firebase. Check your internet connection.",
    "auth/too-many-requests": "Too many attempts. Wait a while and try again.",
    "firebase-sdk-unavailable": "Firebase could not load. Sign-in is required to play; reconnect and reload."
  };
  console.warn("Firebase authentication failed:", error);
  authMessage.textContent = messages[error?.code] || "Sign-in failed. Check your details and try again.";
  authMessage.classList.add("error");
}

async function runAuthAction(action, successMessage) {
  const buttons = [
    "btn-email-login", "btn-email-signup", "btn-google-login", "btn-sign-out",
    "welcome-login", "welcome-signup", "welcome-google", "btn-link-google"
  ]
    .map(id => document.getElementById(id));
  buttons.forEach(button => { button.disabled = true; });
  authMessage.textContent = "Connecting to your account…";
  authMessage.classList.remove("error");
  welcomeMessage.textContent = "Connecting to your account…";
  welcomeMessage.classList.remove("error");
  try {
    const user = await action();
    if (user === undefined) return;
    if (profileNameState !== "error") {
      authMessage.textContent = successMessage;
      authMessage.classList.remove("error");
    }
    welcomeMessage.textContent = successMessage;
    welcomeMessage.classList.remove("error");
    passwordInput.value = "";
    welcomePasswordInput.value = "";
    if (profileModal.open && latestMaintenance?.enabled) {
      if (isMaintenanceOwner(user)) {
        closeModalSafe(profileModal);
        await requestAdminAccess();
      } else {
        authMessage.textContent = "Signed in, but this is not the owner account.";
        authMessage.classList.add("error");
      }
    }
  } catch (error) {
    showAuthError(error);
    welcomeMessage.textContent = authMessage.textContent;
    welcomeMessage.classList.add("error");
  } finally {
    buttons.forEach(button => { button.disabled = false; });
  }
}

subscribeAuthState(user => {
  document.getElementById("auth-boot-status").classList.add("hidden");
  const isGoogle = Boolean(user?.providerData?.some(provider => provider.providerId === "google.com"));
  const emailVerified = Boolean(user && (isGoogle || user.emailVerified !== false));
  const signedIn = Boolean(user && !user.isAnonymous && emailVerified);
  const verifyBox = document.getElementById("welcome-verify-actions");
  if (verifyBox) verifyBox.classList.toggle("hidden", !(user && !user.isAnonymous && !emailVerified));
  if (user && !user.isAnonymous && !emailVerified && welcomeMessage) {
    welcomeMessage.textContent = "Please verify your email address (check your inbox or spam folder) before playing.";
    welcomeMessage.classList.remove("error");
  }
  const identity = signedIn ? `${user.uid}:account` : "none";
  document.documentElement.toggleAttribute("data-account-ready", signedIn);
  document.getElementById("btn-admin").classList.toggle("hidden", !signedIn || !isMaintenanceOwner(user));
  if (identity === currentAuthIdentity) {
    currentAuthUser = user;
    document.getElementById("btn-link-google").classList.toggle(
      "hidden", !signedIn || isGoogle
    );
    return;
  }
  const previousIdentity = currentAuthIdentity;
  currentAuthIdentity = identity;
  currentAuthUser = user;
  deleteAccountMethods.classList.add("hidden");
  deletePassword.value = "";
  deleteAccountStatus.textContent = "";
  const nextScope = playerScope(user);
  const mustRefresh = identityReady !== signedIn || nextScope !== saveScope;
  saveScope = nextScope;
  identityReady = signedIn;
  if (mustRefresh) refreshPlayerGames();
  setAutomaticBackupContext();
  try {
    const identityAlert = document.getElementById("identity-alert");
    if (firebaseAvailable) {
      if (signedIn) localStorage.setItem("dc_last_identity_v1", "account");
      identityAlert.classList.add("hidden");
    } else {
      const lastIdentity = localStorage.getItem("dc_last_identity_v1");
      const hasAccountSaves = lastIdentity === null && Object.keys(localStorage).some(key => key.startsWith("dc_save_v1:account:"));
      if (lastIdentity === "account" || hasAccountSaves) {
        identityAlert.textContent = "Sign-in is unavailable. Reconnect and reload to access your account saves.";
        identityAlert.classList.remove("hidden");
      }
    }
  } catch (error) {
    reportGameStorageError(error);
  }
  document.getElementById("btn-link-google").classList.toggle("hidden", !signedIn || user.providerData?.some(provider => provider.providerId === "google.com"));
  if (!isMaintenanceOwner(user) || (previousIdentity !== null && previousIdentity !== identity)) {
    setAdminSessionUnlocked(false);
    closeModalSafe(document.getElementById("modal-admin"));
  }
  authStatus.textContent = signedIn
    ? `Signed in as ${user.email || "your account"}`
    : "Sign in to play.";
  passwordInput.value = "";
  welcomePasswordInput.value = "";
  authMessage.textContent = "";
  authMessage.classList.remove("error");
  if (signedIn) {
    setPlayerName("Anonymous");
    setProfileLabel("Account");
    loadAccountName(user);
  } else {
    ++profileLoadSequence;
    const name = getPlayerName();
    setProfileLabel(name);
    usernameInput.value = name === "Anonymous" ? "" : name;
    showProfileNameState("guest");
  }
  if (signedIn) {
    closeModalSafe(welcomeModal);
  } else {
    if (!firebaseAvailable) {
      welcomeMessage.textContent = "Firebase could not load. Sign-in is required to play; reconnect and reload.";
      welcomeMessage.classList.add("error");
    }
    if (!latestMaintenance?.enabled) openModalSafe(welcomeModal);
  }
});

finishGoogleRedirect().catch(error => {
  showAuthError(error);
  welcomeMessage.textContent = authMessage.textContent;
  welcomeMessage.classList.add("error");
});

welcomeModal.addEventListener("cancel", event => event.preventDefault());
welcomeForm.addEventListener("submit", event => {
  event.preventDefault();
  emailInput.value = welcomeEmailInput.value;
  passwordInput.value = welcomePasswordInput.value;
  runAuthAction(() => signInEmail(welcomeEmailInput.value, welcomePasswordInput.value), "Signed in successfully.");
});
document.getElementById("welcome-signup").addEventListener("click", () => {
  if (!welcomeForm.reportValidity()) return;
  if (welcomePasswordInput.value.length < 6) {
    welcomeMessage.textContent = "Choose a password with at least 6 characters.";
    welcomeMessage.classList.add("error");
    return;
  }
  emailInput.value = welcomeEmailInput.value;
  passwordInput.value = welcomePasswordInput.value;
  runAuthAction(() => signUpEmail(welcomeEmailInput.value, welcomePasswordInput.value), "Account created! Check your email for a verification link.");
});
document.getElementById("btn-resend-verification")?.addEventListener("click", async () => {
  try {
    await resendVerificationEmail();
    welcomeMessage.textContent = "Verification email sent! Check your inbox and spam folder.";
    welcomeMessage.classList.remove("error");
  } catch (error) {
    welcomeMessage.textContent = error?.message || "Could not send verification email.";
    welcomeMessage.classList.add("error");
  }
});
document.getElementById("btn-check-verification")?.addEventListener("click", async () => {
  try {
    await currentAuthUser?.reload?.();
    await currentAuthUser?.getIdToken?.(true);
    window.location.reload();
  } catch (error) {
    welcomeMessage.textContent = error?.message || "Could not refresh verification status.";
    welcomeMessage.classList.add("error");
  }
});
document.getElementById("welcome-google").addEventListener("click", () => {
  runAuthAction(() => signInGoogle(), "Signed in with Google.");
});
document.getElementById("btn-profile").addEventListener("click", () => {
  updateCloudStatus();
  if (profileNameState !== "error") {
    authMessage.textContent = "";
    authMessage.classList.remove("error");
  }
  openModalSafe(profileModal);
});
document.getElementById("close-profile").addEventListener("click", () => closeModalSafe(profileModal));
document.getElementById("save-profile").addEventListener("click", async () => {
  const cleanName = usernameInput.value.trim();
  if (!cleanName || cleanName.length > 20) {
    authMessage.textContent = "Choose a display name of up to 20 characters.";
    authMessage.classList.add("error");
    usernameInput.focus();
    return;
  }
  const user = currentAuthUser;
  if (!user || user.isAnonymous) {
    authMessage.textContent = "Sign in before saving a display name.";
    authMessage.classList.add("error");
    return;
  }
  saveProfileBtn.disabled = true;
  authMessage.textContent = "Saving your name…";
  authMessage.classList.remove("error");
  try {
    await updateAccountDisplayName(cleanName);
    if (currentAuthUser?.uid !== user.uid) throw new Error("The signed-in account changed.");
    setPlayerName(cleanName);
    setProfileLabel(cleanName);
    showProfileNameState("ready");
    const mult = puzzleData?.difficulty?.multiplier || 1.0;
    const results = getSavedResults(activeDate);
    if (Object.keys(results).length && !await syncScoreToLeaderboard(activeDate, results, mult)) {
      showToast("Name saved, but score sync failed; the score remains on this device.");
      return;
    }
    closeModalSafe(profileModal);
    showToast("Display name saved");
  } catch (error) {
    console.error("Could not save the display name:", error);
    authMessage.textContent = error?.code === "display-name/inappropriate"
      ? "Please choose a different display name."
      : "Could not save your name to your account. Check your connection and try again.";
    authMessage.classList.add("error");
  } finally {
    saveProfileBtn.disabled = profileNameState === "loading" || profileNameState === "error";
  }
});
retryProfileBtn.addEventListener("click", () => {
  if (currentAuthUser && !currentAuthUser.isAnonymous) {
    authMessage.textContent = "";
    authMessage.classList.remove("error");
    loadAccountName(currentAuthUser);
  }
});
document.getElementById("btn-email-login").addEventListener("click", () => {
  runAuthAction(() => signInEmail(emailInput.value, passwordInput.value), "Signed in successfully.");
});
document.getElementById("btn-email-signup").addEventListener("click", () => {
  if (passwordInput.value.length < 6) {
    authMessage.textContent = "Choose a password with at least 6 characters.";
    authMessage.classList.add("error");
    return;
  }
  runAuthAction(() => signUpEmail(emailInput.value, passwordInput.value), "Account created successfully.");
});
document.getElementById("btn-link-google").addEventListener("click", () => {
  runAuthAction(async () => {
    const user = await linkGoogleAccount();
    if (user) document.getElementById("btn-link-google").classList.add("hidden");
    return user;
  }, "Google linked to your existing account.");
});
document.getElementById("btn-google-login").addEventListener("click", () => {
  runAuthAction(() => signInGoogle(), "Signed in with Google.");
});
signOutButton.addEventListener("click", async () => {
  closeModalSafe(profileModal);
  try {
    flushCrosswords();
    const notBackedUp = !await flushAutomaticBackup();
    await signOutAccount();
    if (notBackedUp) showToast("Cloud backup was not confirmed. Your progress remains on this device.");
  } catch (error) {
    console.error("Could not sign out:", error);
    showToast("Could not sign out. Please try again.");
  }
});

// Leaderboard Modal (Per-Player Scorecard Share)
const lbModal = document.getElementById("modal-leaderboard");
let leaderboardLoadSequence = 0;
lbModal.addEventListener("close", () => {
  if (!lbModal.open) leaderboardLoadSequence++;
});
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
  ) + "\n📱 Scores saved on this device");
}

export function shareMyScorecard() {
  shareSpecificPlayer(null);
}

document.getElementById("btn-share-mine").addEventListener("click", shareMyScorecard);
document.getElementById("btn-share-all").addEventListener("click", () => {
  if (selectedLeaderboardRow) shareSpecificPlayer(selectedLeaderboardRow);
});

document.getElementById("btn-leaderboard").addEventListener("click", async () => {
  if (!activeDate) return;
  const loadSequence = ++leaderboardLoadSequence;
  const date = activeDate;
  const mode = evilMode ? "evil" : "normal";
  const identity = currentAuthIdentity;
  selectedLeaderboardRow = null;
  document.getElementById("btn-share-all").disabled = true;
  const lbHeading = document.getElementById("leaderboard-heading");
  if (lbHeading) {
    lbHeading.innerHTML = `${evilMode ? "😈 Evil Standings" : "🏆 Daily Standings"} · <span id="lb-date"></span>`;
  }
  document.getElementById("lb-date").textContent = activeDate;
  const tbody = document.getElementById("lb-body");
  const status = document.getElementById("lb-status");
  tbody.innerHTML = "";
  status.textContent = "Loading standings...";
  openModalSafe(lbModal);

  const { rows, cloudAvailable } = await fetchLeaderboard(date, mode);
  if (loadSequence !== leaderboardLoadSequence || !lbModal.open) return;
  if (activeDate !== date || (evilMode ? "evil" : "normal") !== mode || currentAuthIdentity !== identity) {
    status.textContent = "The selected edition, mode, or account changed. Close and reopen standings.";
    return;
  }
  status.textContent = cloudAvailable
    ? "Cloud standings loaded. Entries marked ‘device only’ have not been confirmed in the cloud. Scores are player-reported and not verified."
    : "Cloud standings unavailable. Showing cached scores on this device only. Scores are player-reported and not verified.";

  const frag = document.createDocumentFragment();
  rows.forEach((r, idx) => {
    const pts = typeof r.totalScore === "number" ? r.totalScore : computeTotalPoints(r, r.multiplier || 1.0);
    const tr = document.createElement("tr");
    tr.className = "lb-row";
    const addCell = (text, strong = false) => {
      const cell = document.createElement("td");
      if (strong) {
        const value = document.createElement("strong");
        value.textContent = text;
        cell.appendChild(value);
      } else {
        cell.textContent = text;
      }
      tr.appendChild(cell);
    };
    const evilTags = evilMode
      ? `${r.mercyMode ? " · Mercy" : ""}${r.gaslit ? " · GASLIT" : ""}`
      : "";
    addCell(String(idx + 1));
    addCell(`${r.name || "Anonymous"}${r.localOnly ? " (device only)" : ""}${evilTags}`, true);
    addCell(String(pts), true);
    addCell(r.wordsmith?.solved ? `${r.wordsmith.guesses}/6` : (r.wordsmith && evilMode ? "DNF" : "—"));
    addCell(r.links?.solved ? `${r.links.mistakes} err` : (r.links && evilMode ? "DNF" : "—"));
    addCell(r.mini?.solved ? `${r.mini.seconds}s` : (r.mini && evilMode ? "DNF" : "—"));
    addCell(r.midi?.solved ? `${r.midi.seconds}s` : (r.midi && evilMode ? "DNF" : "—"));
    addCell(r.daily?.solved ? `${r.daily.seconds}s` : (r.daily && evilMode ? "DNF" : "—"));
    addCell(r.atlas?.solved ? `${r.atlas.guesses} guesses` : (r.atlas && evilMode ? "DNF" : "—"));
    const shareCell = document.createElement("td");
    const shareButton = document.createElement("button");
    shareButton.type = "button";
    shareButton.className = "btn-share-sm";
    shareButton.textContent = "📤 Share";
    shareCell.appendChild(shareButton);
    tr.appendChild(shareCell);
    shareButton.addEventListener("click", (ev) => {
      ev.stopPropagation();
      tbody.querySelectorAll("tr").forEach(el => el.classList.remove("selected-player"));
      tr.classList.add("selected-player");
      selectedLeaderboardRow = r;
      document.getElementById("btn-share-all").disabled = false;
      shareSpecificPlayer(r);
    });
    tr.addEventListener("click", () => {
      tbody.querySelectorAll("tr").forEach(el => el.classList.remove("selected-player"));
      tr.classList.add("selected-player");
      selectedLeaderboardRow = r;
      document.getElementById("btn-share-all").disabled = false;
    });
    frag.appendChild(tr);
  });
  tbody.appendChild(frag);
});

// Admin Telemetry, Maintenance Mode & Diagnostics Modal
const adminModal = document.getElementById("modal-admin");
const maintToggleEl = document.getElementById("toggle-maintenance-mode");
const maintMsgInput = document.getElementById("input-maintenance-msg");

function renderAdminAnswers(data) {
  const dateEl = document.getElementById("admin-answers-date");
  const contentEl = document.getElementById("admin-answers-content");
  if (!data) {
    dateEl.textContent = "No edition loaded.";
    contentEl.textContent = "";
    return;
  }
  dateEl.textContent = `Edition: ${data.date}`;
  const categories = data.links.categories.map(category =>
    `${category.title || "Unnamed category"}: ${category.words.join(", ")}`
  );
  const lines = [
    `Wordsmith: ${data.wordsmith.answer}`,
    `Atlas: ${data.atlas.target.name || "Answer unavailable"}`,
    "",
    "Links:",
    ...categories
  ];
  if (data.evil) {
    const evilCategories = (data.evil.links?.categories || []).map(category =>
      `${category.title || "Unnamed category"}: ${(category.words || []).join(", ")}`
    );
    lines.push(
      "",
      "--- EVIL BITTY ---",
      `Absurdle (pool seed): ${data.evil.wordsmith?.answer || "Unavailable"}`,
      `Unknown: ${data.evil.atlas?.target?.name || "Answer unavailable"}`,
      "",
      "Unlinked:",
      ...evilCategories
    );
  }
  contentEl.textContent = lines.join("\n");
}

function renderAdminPanel() {
  if (!isAdminSessionUnlocked()) return;
  applyMaintenanceView();
  renderAdminAnswers(puzzleData);

  const metricsEl = document.getElementById("admin-metrics");
  const jsonEl = document.getElementById("admin-json");
  if (!metricsEl || !jsonEl) return;

  let storageBytes = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i) || "";
    const v = localStorage.getItem(k) || "";
    storageBytes += (k.length + v.length) * 2;
  }

  const dictCached = Boolean(localStorage.getItem("dc_valid_words_v2"));
  const perfActive = document.body.classList.contains("perf-mode");
  const cbActive = document.body.classList.contains("colorblind");
  const isEvil = typeof evilMode !== "undefined" && Boolean(evilMode);
  const isMercy = typeof mercyMode !== "undefined" && Boolean(mercyMode);
  const debtState = typeof readStreakDebt === "function" ? readStreakDebt() : { debt: 0 };

  const lbSelect = document.getElementById("admin-lb-mode");
  if (lbSelect && !lbSelect.dataset?.userChanged) {
    lbSelect.value = isEvil ? "evil" : "normal";
  }

  metricsEl.innerHTML = `
    <div class="stat-tile"><div class="stat-value">${activeDate || "—"}</div><div class="stat-label">Edition</div></div>
    <div class="stat-tile"><div class="stat-value">${isEvil ? "EVIL" : "NORMAL"}</div><div class="stat-label">Mode</div></div>
    <div class="stat-tile"><div class="stat-value">${mountedTabs.size}/6</div><div class="stat-label">Mounted Tabs</div></div>
    <div class="stat-tile"><div class="stat-value">${Math.round(storageBytes / 1024)} KB</div><div class="stat-label">LocalStorage</div></div>
    <div class="stat-tile"><div class="stat-value">${dictCached ? "Ready" : "Cold"}</div><div class="stat-label">Word Bank</div></div>
    <div class="stat-tile"><div class="stat-value">${debtState.debt}</div><div class="stat-label">Evil Debt</div></div>
    <div class="stat-tile"><div class="stat-value">${perfActive ? "ON" : "OFF"}</div><div class="stat-label">Perf Mode</div></div>
    <div class="stat-tile"><div class="stat-value">${cbActive ? "ON" : "OFF"}</div><div class="stat-label">Colorblind</div></div>
  `;

  jsonEl.textContent = JSON.stringify({
    playerName: getPlayerName(),
    mode: isEvil ? "evil" : "normal",
    mercyMode: isMercy,
    evilDebt: debtState.debt,
    activeDate,
    activeTab,
    maintenance: latestMaintenance,
    difficulty: puzzleData?.difficulty || null,
    cachedEditions: [...editionCache.keys()],
    todayResults: getSavedResults(activeDate)
  }, null, 2);
}

async function requestAdminAccess() {
  const maintenanceStatus = document.getElementById("maintenance-access-status");
  const reportAdminStatus = message => {
    if (latestMaintenance?.enabled && !isAdminSessionUnlocked() && maintenanceStatus) {
      maintenanceStatus.textContent = message;
    } else {
      showToast(message);
    }
  };

  if (!isMaintenanceOwner()) {
    authMessage.textContent = firebaseAvailable
      ? "Sign in with the owner account to access admin tools."
      : "Firebase could not load. Reload to try again, or turn off maintenance in the Firebase console.";
    authMessage.classList.add("error");
    if (latestMaintenance?.enabled && maintenanceStatus) {
      maintenanceStatus.textContent = firebaseAvailable
        ? "Sign in with the owner account in the profile dialog, then try again."
        : "Firebase could not load. Reload or use the Firebase console to turn off maintenance.";
    }
    openModalSafe(profileModal);
    return;
  }

  if (isAdminSessionUnlocked()) {
    renderAdminPanel();
    openModalSafe(adminModal);
    return;
  }

  const lock = getAdminLockState();
  const now = Date.now();
  if (lock.until && now < lock.until) {
    const secLeft = Math.ceil((lock.until - now) / 1000);
    reportAdminStatus(`Admin locked. Try again in ${secLeft} seconds.`);
    return;
  }

  const entered = window.prompt("Enter Admin Passcode:");
  if (entered === null) return;

  const hash = await sha256Hex(entered);
  if (!isMaintenanceOwner()) {
    setAdminSessionUnlocked(false);
    closeModalSafe(adminModal);
    reportAdminStatus("Sign in with the owner account to access admin tools.");
    return;
  }
  if (hash === ADMIN_PASSCODE_SHA256) {
    setAdminLockState({ fails: 0, until: 0 });
    setAdminSessionUnlocked(true);
    renderAdminPanel();
    openModalSafe(adminModal);
    reportAdminStatus("Admin tools unlocked.");
  } else {
    const nextFails = (lock.fails || 0) + 1;
    if (nextFails >= MAX_ADMIN_ATTEMPTS) {
      setAdminLockState({ fails: 0, until: now + LOCKOUT_MS });
      reportAdminStatus("Too many incorrect passcodes. Admin access is locked for 5 minutes.");
    } else {
      setAdminLockState({ fails: nextFails, until: 0 });
      reportAdminStatus(`Incorrect passcode (${nextFails}/${MAX_ADMIN_ATTEMPTS}).`);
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
  try {
    latestMaintenance = await setMaintenanceMode(enabled, message);
    applyMaintenanceView();
    renderAdminPanel();
    showToast(firebaseAvailable
      ? (enabled ? "Maintenance mode turned ON" : "Maintenance mode turned OFF")
      : "Maintenance mode saved on this browser only; Firebase is unavailable.");
  } catch (error) {
    console.error("Could not save maintenance mode:", error);
    showToast(error?.code === "owner-required"
      ? "Only the owner account can change maintenance mode."
      : error?.code === "permission-denied"
        ? "Firebase denied the change. Check the owner account and published Firestore rules."
        : "Could not save maintenance mode to Firebase. Check your connection and try again.");
  }
});

document.getElementById("btn-admin-lock")?.addEventListener("click", () => {
  setAdminSessionUnlocked(false);
  closeModalSafe(adminModal);
  showToast("Admin session locked");
});

document.getElementById("btn-maintenance-admin")?.addEventListener("click", requestAdminAccess);
document.documentElement.dataset.maintenanceReady = "true";
adminModal.addEventListener("close", () => {
  document.getElementById("admin-answers").open = false;
  document.getElementById("admin-answers-date").textContent = "";
  document.getElementById("admin-answers-content").textContent = "";
});
document.getElementById("close-admin").addEventListener("click", () => closeModalSafe(adminModal));
document.getElementById("btn-admin").addEventListener("click", () => {
  closeModalSafe(settingsModal);
  requestAdminAccess();
});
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
document.getElementById("admin-lb-mode")?.addEventListener("change", event => {
  event.currentTarget.dataset.userChanged = "1";
});
document.getElementById("btn-admin-clear-leaderboard").addEventListener("click", async event => {
  if (!isAdminSessionUnlocked() || !isMaintenanceOwner()) return closeModalSafe(adminModal);
  if (!activeDate) return showToast("Choose an edition first.");
  const date = activeDate;
  const lbMode = document.getElementById("admin-lb-mode")?.value || (evilMode ? "evil" : "normal");
  const lbLabel = lbMode === "evil" ? "Evil Bitty leaderboard" : "Daily leaderboard";
  if (!confirm(`Permanently delete every player's ${lbLabel} entry for ${date}? Local saves remain and players may submit again.`)) return;
  const button = event.currentTarget;
  const status = document.getElementById("admin-clear-status");
  button.disabled = true;
  status.classList.remove("error");
  status.textContent = `Clearing ${lbLabel} entries for ${date}…`;
  try {
    const count = await clearLeaderboardEntries(date, lbMode);
    document.getElementById("admin-entry-list").replaceChildren();
    status.textContent = `Deleted ${count} ${lbLabel} ${count === 1 ? "entry" : "entries"} for ${date}.`;
  } catch (error) {
    console.error("Could not clear leaderboard entries:", error);
    status.classList.add("error");
    status.textContent = "Could not finish clearing entries. Some may already be deleted; check the connection and deployed Firestore rules, then retry.";
  } finally {
    button.disabled = false;
  }
});
document.getElementById("btn-admin-list-entries").addEventListener("click", async event => {
  if (!isAdminSessionUnlocked() || !isMaintenanceOwner()) return closeModalSafe(adminModal);
  if (!activeDate) return showToast("Choose an edition first.");
  const date = activeDate;
  const lbMode = document.getElementById("admin-lb-mode")?.value || (evilMode ? "evil" : "normal");
  const lbLabel = lbMode === "evil" ? "Evil Bitty" : "Daily";
  const button = event.currentTarget;
  const status = document.getElementById("admin-clear-status");
  const list = document.getElementById("admin-entry-list");
  button.disabled = true;
  status.classList.remove("error");
  status.textContent = `Loading ${lbLabel} entries for ${date}…`;
  list.replaceChildren();
  try {
    const entries = await listLeaderboardEntries(date, lbMode);
    if (activeDate !== date || !isAdminSessionUnlocked()) return;
    status.textContent = entries.length ? `Select a ${lbLabel} entry to delete from ${date}.` : `No cloud ${lbLabel} entries for ${date}.`;
    for (const entry of entries) {
      const row = document.createElement("div");
      row.className = "admin-entry-row";
      const label = document.createElement("span");
      label.textContent = `${entry.name} (${entry.id}) · ${entry.totalScore ?? 0} pts`;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn-secondary";
      remove.textContent = "Delete";
      remove.setAttribute("aria-label", `Delete ${entry.name}'s entry`);
      remove.addEventListener("click", async () => {
        if (!isAdminSessionUnlocked() || !isMaintenanceOwner()) return closeModalSafe(adminModal);
        if (!confirm(`Delete ${entry.name}'s ${lbLabel} leaderboard entry for ${date}? Their local save may be submitted again.`)) return;
        remove.disabled = true;
        status.classList.remove("error");
        try {
          await deleteLeaderboardEntry(date, entry.id, lbMode);
          row.remove();
          status.textContent = `Deleted ${entry.name}'s ${lbLabel} entry for ${date}.`;
        } catch (error) {
          console.error("Could not delete leaderboard entry:", error);
          status.classList.add("error");
          status.textContent = "Could not finish deleting the entry. It may already be deleted; reload entries and retry if needed.";
          remove.disabled = false;
        }
      });
      row.append(label, remove);
      list.appendChild(row);
    }
  } catch (error) {
    console.error("Could not load leaderboard entries:", error);
    status.classList.add("error");
    status.textContent = "Could not load cloud entries. Check the connection and try again.";
  } finally {
    button.disabled = false;
  }
});
document.getElementById("btn-admin-reset-debt")?.addEventListener("click", () => {
  if (!isAdminSessionUnlocked()) return closeModalSafe(adminModal);
  writeStreakDebt({ debt: 0, lastCheckedDate: losAngelesToday(), lastClearedDate: null });
  const debtBadge = document.getElementById("evil-debt-badge");
  if (debtBadge) debtBadge.textContent = "Debt: 0";
  renderAdminPanel();
  showToast("Evil Bitty streak debt reset to 0.");
});

const ADMIN_GH_PAT_KEY = "dc_admin_gh_pat_v1";
const opsPatInput = document.getElementById("admin-gh-pat");
if (opsPatInput) {
  try { opsPatInput.value = sessionStorage.getItem(ADMIN_GH_PAT_KEY) || ""; } catch (_) {}
  opsPatInput.addEventListener("input", () => {
    try {
      if (opsPatInput.value.trim()) sessionStorage.setItem(ADMIN_GH_PAT_KEY, opsPatInput.value.trim());
      else sessionStorage.removeItem(ADMIN_GH_PAT_KEY);
    } catch (_) {}
  });
}

function getOpsPat() {
  const val = opsPatInput?.value?.trim();
  if (val) return val;
  try { return sessionStorage.getItem(ADMIN_GH_PAT_KEY) || ""; } catch (_) { return ""; }
}

document.getElementById("btn-admin-ops-refresh")?.addEventListener("click", async () => {
  if (!isAdminSessionUnlocked()) return closeModalSafe(adminModal);
  const out = document.getElementById("admin-ops-status");
  if (!out) return;
  out.textContent = "Checking live daily.json and GitHub Actions...";
  const lines = [];
  try {
    const res = await fetch(`data/daily.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = await res.json();
    const today = losAngelesToday();
    lines.push(`Live daily.json: ${d.date} (${d.date === today ? "matches today" : `expected ${today}`})`);
    lines.push(`Difficulty: ${d.difficulty?.label || "?"} (x${d.difficulty?.multiplier ?? "?"})`);
    lines.push(`Evil block: ${d.evil ? "present" : "MISSING"}`);
  } catch (err) {
    lines.push(`Live daily.json check failed: ${err.message}`);
  }
  try {
    const pat = getOpsPat();
    const headers = pat ? { Authorization: `Bearer ${pat}` } : {};
    const runsRes = await fetch("https://api.github.com/repos/Soocle101/the-itty-bitty-wordle/actions/runs?per_page=5", { headers });
    if (!runsRes.ok) throw new Error(`HTTP ${runsRes.status}`);
    const runsJson = await runsRes.json();
    lines.push("", "Recent GitHub Actions runs:");
    for (const run of (runsJson.workflow_runs || []).slice(0, 5)) {
      lines.push(`• ${run.name}: ${run.status}${run.conclusion ? ` (${run.conclusion})` : ""} — ${run.created_at}`);
    }
  } catch (err) {
    lines.push("", `GitHub Actions status failed: ${err.message}`);
  }
  out.textContent = lines.join("\n");
});

document.getElementById("btn-admin-trigger-nightly")?.addEventListener("click", async () => {
  if (!isAdminSessionUnlocked()) return closeModalSafe(adminModal);
  const out = document.getElementById("admin-ops-status");
  const pat = getOpsPat();
  if (!pat) {
    if (out) out.textContent = "Paste a session GitHub PAT (with Actions write permission) first.";
    return;
  }
  const forceRegen = Boolean(document.getElementById("admin-force-regen")?.checked);
  if (out) out.textContent = `Dispatching Nightly Daily Puzzles (force_regen=${forceRegen})...`;
  try {
    const res = await fetch("https://api.github.com/repos/Soocle101/the-itty-bitty-wordle/actions/workflows/nightly-puzzles.yml/dispatches", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${pat}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ ref: "main", inputs: { force_regen: forceRegen } })
    });
    if (res.status === 204) {
      if (out) out.textContent = `Nightly Daily Puzzles triggered (force_regen=${forceRegen}). Click "Check Live & Actions" in a few seconds.`;
      showToast("Nightly workflow dispatched!");
    } else {
      const txt = await res.text();
      if (out) out.textContent = `Dispatch failed (HTTP ${res.status}): ${txt}`;
    }
  } catch (err) {
    if (out) out.textContent = `Dispatch error: ${err.message}`;
  }
});

document.getElementById("btn-admin-rebuild-pages")?.addEventListener("click", async () => {
  if (!isAdminSessionUnlocked()) return closeModalSafe(adminModal);
  const out = document.getElementById("admin-ops-status");
  const pat = getOpsPat();
  if (!pat) {
    if (out) out.textContent = "Paste a session GitHub PAT (with Pages write permission) first.";
    return;
  }
  if (out) out.textContent = "Requesting GitHub Pages rebuild...";
  try {
    const res = await fetch("https://api.github.com/repos/Soocle101/the-itty-bitty-wordle/pages/builds", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${pat}`,
        Accept: "application/vnd.github+json"
      }
    });
    if (res.ok || res.status === 201 || res.status === 202) {
      if (out) out.textContent = `Pages rebuild requested (HTTP ${res.status}).`;
      showToast("Pages rebuild requested!");
    } else {
      const txt = await res.text();
      if (out) out.textContent = `Pages rebuild failed (HTTP ${res.status}): ${txt}`;
    }
  } catch (err) {
    if (out) out.textContent = `Pages rebuild error: ${err.message}`;
  }
});
document.getElementById("btn-admin-clear-today").addEventListener("click", async event => {
  if (!isAdminSessionUnlocked()) return closeModalSafe(adminModal);
  const user = currentAuthUser;
  const date = activeDate;
  const scope = saveScope;
  if (!user || !date) return;
  if (!confirm(`Permanently reset your ${date} puzzle progress on this device and delete your cloud backup? Your leaderboard entry and other devices are not cleared.`)) return;
  const button = event.currentTarget;
  const status = document.getElementById("admin-clear-status");
  button.disabled = true;
  automaticBackup.select(null);
  let reset = false;
  try {
    let timer;
    await Promise.race([
      automaticBackup.waitForIdle(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Automatic backup is still running. Try again shortly.")), 5000);
      })
    ]).finally(() => clearTimeout(timer));
    if (currentAuthUser?.uid !== user.uid || activeDate !== date || saveScope !== scope || !isAdminSessionUnlocked()) {
      throw new Error("Account or selected edition changed. Try again.");
    }
    const backup = await readProgressBackup(user.uid, date);
    if (currentAuthUser?.uid !== user.uid || activeDate !== date || saveScope !== scope || !isAdminSessionUnlocked()) {
      throw new Error("Account or selected edition changed. Try again.");
    }
    await resetProgressBackup(user.uid, date, backup?.revision ?? null);
    if (currentAuthUser?.uid !== user.uid || activeDate !== date || saveScope !== scope) {
      throw new Error("Cloud backup cleared, but account or edition changed. Local progress was not cleared.");
    }
    unmountPlayerGames(false);
    for (const part of ["results", "ws", "links", "atlas", "cw_mini", "cw_midi", "cw_daily"]) {
      const k = typeof modeKey === "function" ? modeKey(part, date) : `dc_${part}_${date}`;
      localStorage.removeItem(playerSaveKey(scope, k));
    }
    reset = true;
    setAutomaticBackupContext(true);
    updateBadges();
    mountTab(activeTab);
    renderAdminPanel();
    status.textContent = `Your ${date} device progress and cloud backup were reset. Other devices and leaderboard entries are unchanged.`;
    showToast("Your selected edition was reset.");
  } catch (error) {
    console.error("Could not reset puzzle progress:", error);
    status.textContent = error.message || "Could not reset puzzle progress. Check the connection and try again.";
    showToast("Could not complete the reset. See admin status.");
  } finally {
    button.disabled = false;
    if (!reset) setAutomaticBackupContext();
  }
});
document.getElementById("btn-admin-clear-cache").addEventListener("click", () => {
  if (!isAdminSessionUnlocked()) return closeModalSafe(adminModal);
  try {
    clearWordsmithDictionaryCache();
  } catch (error) {
    console.error("Could not clear the dictionary cache:", error);
    showToast("Could not clear the dictionary cache on this device.");
    return;
  }
  editionCache.clear();
  mountedTabs.delete("wordsmith");
  if (activeTab === "wordsmith") mountTab("wordsmith");
  renderAdminPanel();
  showToast("Cleared dictionary & edition cache");
});

document.getElementById("btn-evil-mode")?.addEventListener("click", () => {
  evilMode = !evilMode;
  try {
    const url = new URL(window.location.href);
    if (evilMode) url.searchParams.set("mode", "evil");
    else url.searchParams.delete("mode");
    window.history.replaceState({}, "", url.toString());
  } catch (_) {}
  unmountPlayerGames(true);
  applyModeUI();
  setAutomaticBackupContext();
  updateBadges();
  mountTab(activeTab);
  showToast(evilMode ? "Evil Bitty activated. Trust nothing." : "Returned to Daily Mode.");
});

document.getElementById("btn-mercy-mode")?.addEventListener("click", () => {
  mercyMode = !mercyMode;
  try {
    localStorage.setItem("dc_evil_mercy", mercyMode ? "1" : "0");
  } catch (_) {}
  unmountPlayerGames(true);
  applyModeUI();
  mountTab(activeTab);
  showToast(mercyMode ? "Mercy Mode ON: retroactive mutations & bearing flips disabled." : "Mercy Mode OFF: full Evil Bitty hostility.");
});

document.getElementById("btn-copy-full-day")?.addEventListener("click", async () => {
  if (!activeDate) return;
  const results = getSavedResults(activeDate);
  const baseMult = puzzleData?.difficulty?.multiplier || 1.0;
  const mult = computeEvilMultiplier(baseMult, results, mercyMode);
  const debtState = readStreakDebt();
  const text = formatEvilFullDayCard(activeDate, results, mult, {
    mercyMode,
    streakDebt: debtState.debt
  });
  try {
    await navigator.clipboard.writeText(text);
    showToast("Copied Full Day receipt!");
  } catch (_) {
    shareResultText(text);
  }
});

const evilRulesModal = document.getElementById("modal-evil-rules");
document.getElementById("btn-evil-rules")?.addEventListener("click", () => {
  if (evilRulesModal) openModalSafe(evilRulesModal);
});
document.getElementById("close-evil-rules")?.addEventListener("click", () => {
  if (evilRulesModal) closeModalSafe(evilRulesModal);
});

applyModeUI();

// Initialize Maintenance Status & Edition
applyMaintenanceView();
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
