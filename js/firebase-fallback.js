const PLAYER_NAME_KEY = "dc_player_name_v1";
const PLAYER_ID_KEY = "dc_player_id_v1";
const LOCAL_MAINT_KEY = "dc_local_maintenance";
export const firebaseAvailable = false;

export function isMaintenanceOwner() {
  return false;
}

function localClientId() {
  try {
    let id = localStorage.getItem(PLAYER_ID_KEY);
    if (!id) {
      id = `guest_${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(PLAYER_ID_KEY, id);
    }
    return id;
  } catch (_) {
    return "guest_local";
  }
}

function readJson(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch (_) {
    return fallback;
  }
}

export function getPlayerName() {
  try {
    return localStorage.getItem(PLAYER_NAME_KEY)?.trim() || "Anonymous";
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

export function getPlayerLabel(user = null) {
  return user?.displayName || user?.email?.split("@")[0] || getPlayerName();
}

export function subscribeAuthState(callback) {
  if (typeof callback === "function") callback(null);
  return () => {};
}

export async function updateAccountDisplayName() {
  throw Object.assign(new Error("Firebase is unavailable."), { code: "firebase-sdk-unavailable" });
}

export async function getAccountDisplayName() {
  throw Object.assign(new Error("Firebase is unavailable."), { code: "firebase-sdk-unavailable" });
}

export async function getAccountDeletionStatus() {
  throw authUnavailable();
}

export async function deleteOwnAccount() {
  throw authUnavailable();
}

export async function signOutDeletedAccount() {
  throw authUnavailable();
}

export async function readProgressBackup() {
  throw authUnavailable();
}

export async function writeProgressBackup() {
  throw authUnavailable();
}

export async function deleteProgressBackup() {
  throw authUnavailable();
}

export async function resetProgressBackup() {
  throw authUnavailable();
}

export async function finishGoogleRedirect() {
  return null;
}

function authUnavailable() {
  return Object.assign(new Error("Firebase is unavailable."), { code: "firebase-sdk-unavailable" });
}

export async function signInEmail() {
  throw authUnavailable();
}

export async function linkGoogleAccount() {
  throw authUnavailable();
}

export async function signUpEmail() {
  throw authUnavailable();
}

export async function signInGoogle() {
  throw authUnavailable();
}

export async function signOutAccount() {
  throw authUnavailable();
}

export async function resendVerificationEmail() {
  throw authUnavailable();
}

export async function syncScoreToLeaderboard(dateStr, gameResults = {}, multiplier = 1, options = {}) {
  if (!dateStr || !Object.keys(gameResults).length) return false;
  const mode = options?.mode === "evil" ? "evil" : "normal";
  const key = mode === "evil" ? `dc_evil_lb_cache_${dateStr}` : `dc_lb_cache_${dateStr}`;
  const entries = readJson(key, {});
  const id = localClientId();
  const pointsMap = mode === "evil"
    ? {
      wordsmith: result => Math.max(75, 175 - result.guesses * 12),
      links: result => Math.max(75, 165 - result.mistakes * 18),
      mini: result => Math.max(75, 175 - Math.floor(result.seconds / 4)),
      midi: result => Math.max(100, 225 - Math.floor(result.seconds / 8)),
      daily: result => Math.max(125, 325 - Math.floor(result.seconds / 12)),
      atlas: result => Math.max(75, 175 - result.guesses * 8)
    }
    : {
      wordsmith: result => Math.max(50, 160 - result.guesses * 15),
      links: result => Math.max(60, 150 - result.mistakes * 20),
      mini: result => Math.max(50, 150 - Math.floor(result.seconds / 3)),
      midi: result => Math.max(75, 200 - Math.floor(result.seconds / 6)),
      daily: result => Math.max(100, 300 - Math.floor(result.seconds / 10)),
      atlas: result => Math.max(50, 160 - result.guesses * 12)
    };
  let totalScore = Object.entries(gameResults).reduce((total, [game, result]) => {
    if (!result?.solved || !pointsMap[game]) return total;
    return total + pointsMap[game](result);
  }, 0);
  if (mode === "evil" && ["wordsmith", "links", "mini", "midi", "daily", "atlas"].every(k => gameResults[k]?.solved)) {
    totalScore += 150;
  }
  entries[id] = {
    ...gameResults,
    id,
    name: getPlayerName(),
    totalScore: Math.round(totalScore * (Number(multiplier) || 1)),
    multiplier: Number(multiplier) || 1,
    ...(mode === "evil" ? {
      mode: "evil",
      mercyMode: Boolean(options?.mercyMode),
      dnf: Boolean(options?.dnf),
      gaslit: Boolean(options?.gaslit)
    } : {}),
    updatedAt: Date.now()
  };
  try {
    localStorage.setItem(key, JSON.stringify(entries));
  } catch (_) {}
  return false;
}

export async function fetchLeaderboard(dateStr, mode = "normal") {
  const key = mode === "evil" ? `dc_evil_lb_cache_${dateStr}` : `dc_lb_cache_${dateStr}`;
  const entries = readJson(key, {});
  const rows = Object.values(entries).map(entry => ({ ...entry, localOnly: true }));
  rows.sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0));
  return { rows, cloudAvailable: false };
}

export async function clearLeaderboardEntries() {
  throw authUnavailable();
}

export async function listLeaderboardEntries() {
  throw authUnavailable();
}

export async function deleteLeaderboardEntry() {
  throw authUnavailable();
}

export async function checkCloudConnection() {
  throw authUnavailable();
}

export async function getMaintenanceStatus() {
  return readJson(LOCAL_MAINT_KEY, { enabled: false, message: "" });
}

export function subscribeMaintenanceStatus(callback) {
  if (typeof callback === "function") {
    getMaintenanceStatus().then(callback);
  }
  return () => {};
}

export async function setMaintenanceMode(enabled, message = "We're tuning up puzzles and systems. Back shortly!") {
  const status = {
    enabled: Boolean(enabled),
    message: String(message || "").trim() || "We're tuning up puzzles and systems. Back shortly!"
  };
  try {
    localStorage.setItem(LOCAL_MAINT_KEY, JSON.stringify(status));
  } catch (_) {}
  return status;
}
