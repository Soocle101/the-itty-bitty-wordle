const LEGACY_KEY = /^dc_(?:evil_)?(?:ws|links|atlas|results|cw_(?:mini|midi|daily))_\d{4}-\d{2}-\d{2}$/;
const PREFIX = "dc_save_v1:";
const EDITION_PARTS = ["ws", "links", "atlas", "results", "cw_mini", "cw_midi", "cw_daily"];
const MAX_SNAPSHOT_SIZE = 200000;

function editionKeys(date, mode = "normal") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Invalid edition date.");
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error("Invalid edition date.");
  }
  const prefix = mode === "evil" ? "dc_evil_" : "dc_";
  return EDITION_PARTS.map(part => `${prefix}${part}_${date}`);
}

export function readEditionSaves(storage, scope, date, mode = "normal") {
  const saves = {};
  for (const key of editionKeys(date, mode)) {
    const value = storage.getItem(playerSaveKey(scope, key));
    if (value !== null) saves[key] = value;
  }
  return saves;
}

export function validateEditionSaves(saves, date) {
  const allowed = new Set(editionKeys(date));
  if (!saves || typeof saves !== "object" || Array.isArray(saves)) throw new Error("Invalid backup.");
  const entries = Object.entries(saves);
  if (!entries.length || entries.some(([key, value]) => !allowed.has(key) || typeof value !== "string")) {
    throw new Error("Invalid backup contents.");
  }
  if (JSON.stringify(saves).length > MAX_SNAPSHOT_SIZE) throw new Error("Backup is too large.");
  for (const [, value] of entries) {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid puzzle save.");
  }
}

export function restoreEditionSaves(storage, scope, date, saves) {
  validateEditionSaves(saves, date);
  if (Object.keys(readEditionSaves(storage, scope, date)).length) {
    throw new Error("This edition already has local progress.");
  }
  const added = [];
  try {
    for (const [key, value] of Object.entries(saves)) {
      const target = playerSaveKey(scope, key);
      storage.setItem(target, value);
      added.push(target);
    }
  } catch (error) {
    for (const key of added) storage.removeItem(key);
    throw error;
  }
}

export function playerScope(user) {
  return user && !user.isAnonymous ? `account:${encodeURIComponent(user.uid)}` : "guest";
}

export function playerSaveKey(scope, key) {
  if (!LEGACY_KEY.test(key)) throw new Error("Invalid puzzle save key");
  return `${PREFIX}${scope}:${key}`;
}

export function clearPlayerScope(storage, scope, uid) {
  const prefix = `${PREFIX}${scope}:`;
  const backupPrefix = `dc_auto_backup_v1:${scope}:`;
  const pausedBackupPrefix = `dc_auto_backup_paused_v1:${scope}:`;
  const saves = [];
  const caches = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if ((key?.startsWith(prefix) && LEGACY_KEY.test(key.slice(prefix.length))) ||
        key?.startsWith(backupPrefix) || key?.startsWith(pausedBackupPrefix) ||
        key === `dc_evil_streak_debt_v1:${scope}`) saves.push(key);
    else if (/^dc_(?:evil_)?lb_cache_\d{4}-\d{2}-\d{2}$/.test(key || "")) caches.push(key);
  }
  for (const key of saves) storage.removeItem(key);
  for (const key of caches) {
    const entries = JSON.parse(storage.getItem(key) || "{}");
    if (!entries || typeof entries !== "object" || Array.isArray(entries)) throw new Error("Invalid leaderboard cache.");
    if (Object.hasOwn(entries, uid)) {
      delete entries[uid];
      storage.setItem(key, JSON.stringify(entries));
    }
  }
}

export function importSaves(storage, sourceScope, targetScope) {
  if (sourceScope === targetScope) throw new Error("Cannot import saves into the same profile");
  const grouped = new Map();
  for (let i = 0; i < storage.length; i++) {
    const storedKey = storage.key(i);
    const prefix = sourceScope === "legacy" ? "" : `${PREFIX}${sourceScope}:`;
    if (!storedKey?.startsWith(prefix)) continue;
    const key = storedKey.slice(prefix.length);
    if (!LEGACY_KEY.test(key)) continue;
    const value = storage.getItem(storedKey);
    if (value === null) continue;
    const date = key.slice(-10);
    if (!grouped.has(date)) grouped.set(date, new Map());
    grouped.get(date).set(key, value);
  }
  const games = {
    ws: "wordsmith", links: "links", atlas: "atlas",
    cw_mini: "mini", cw_midi: "midi", cw_daily: "daily"
  };
  const parseResults = value => {
    const results = value === null ? {} : JSON.parse(value);
    if (!results || typeof results !== "object" || Array.isArray(results)) {
      throw new Error("Invalid saved results.");
    }
    return results;
  };
  let importedDates = 0;
  for (const [date, entries] of grouped) {
    const resultKey = `dc_results_${date}`;
    const targetResultKey = playerSaveKey(targetScope, resultKey);
    const oldResults = storage.getItem(targetResultKey);
    const destinationResults = parseResults(oldResults);
    const sourceResults = parseResults(entries.get(resultKey) ?? null);
    const writes = [];
    let resultsChanged = false;
    for (const [part, game] of Object.entries(games)) {
      const key = `dc_${part}_${date}`;
      const target = playerSaveKey(targetScope, key);
      const existing = storage.getItem(target);
      if (existing !== null || Object.hasOwn(destinationResults, game)) continue;
      if (entries.has(key)) writes.push([target, entries.get(key), null]);
      if (Object.hasOwn(sourceResults, game)) {
        destinationResults[game] = sourceResults[game];
        resultsChanged = true;
      }
    }
    if (resultsChanged) writes.push([targetResultKey, JSON.stringify(destinationResults), oldResults]);
    const applied = [];
    try {
      for (const [key, value, previous] of writes) {
        storage.setItem(key, value);
        applied.push([key, previous]);
      }
    } catch (error) {
      for (const [key, previous] of applied.reverse()) {
        if (previous === null) storage.removeItem(key);
        else storage.setItem(key, previous);
      }
      throw error;
    }
    if (writes.length) importedDates++;
  }
  return importedDates;
}

export function resultDates(storage, scope, mode = "normal") {
  const part = mode === "evil" ? "dc_evil_results_" : "dc_results_";
  const prefix = `${PREFIX}${scope}:${part}`;
  const dates = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(prefix)) dates.push(key.slice(prefix.length));
  }
  return dates;
}
