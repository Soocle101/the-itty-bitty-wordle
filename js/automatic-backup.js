import { readEditionSaves, restoreEditionSaves, validateEditionSaves } from "./player-saves.js?v=20261221-32";

const BACKUP_INTERVAL_MS = 30000;
const RETRY_INTERVAL_MS = 60000;

export function isSignificantSaveChange(key, previous, current) {
  if (previous === current) return false;
  if (!key.includes(":dc_cw_") || previous === null) return true;
  try {
    const before = JSON.parse(previous);
    const after = JSON.parse(current);
    delete before.seconds;
    delete after.seconds;
    return JSON.stringify(before) !== JSON.stringify(after);
  } catch {
    return true;
  }
}

export function createAutomaticBackup({ storage, read, write, isOnline, onStatus, onRestore }) {
  let context = null;
  let timer = null;
  let generation = 0;
  let running = false;
  let inFlight = null;
  let queued = false;
  let knownMarker;
  let paused = false;

  const markerKey = ({ scope, date }) => `dc_auto_backup_v1:${scope}:${date}`;
  const pauseKey = ({ scope, date }) => `dc_auto_backup_paused_v1:${scope}:${date}`;
  const snapshot = ({ scope, date }) => readEditionSaves(storage, scope, date);
  const same = (left, right) => {
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length && keys.every(key => left[key] === right[key]);
  };
  const current = token => token === generation && context !== null;

  function schedule(delay) {
    if (!context || timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      void sync();
    }, delay);
  }

  async function sync() {
    if (!context) return;
    if (running) {
      queued = true;
      return inFlight;
    }
    if (!isOnline()) {
      onStatus("offline");
      schedule(RETRY_INTERVAL_MS);
      return;
    }
    running = true;
    inFlight = performSync();
    try {
      await inFlight;
    } finally {
      running = false;
      inFlight = null;
      if (queued) {
        queued = false;
        schedule(0);
      }
    }
  }

  async function performSync() {
    const token = generation;
    const selected = context;
    try {
      const backup = await read(selected.uid, selected.date);
      if (!current(token)) return;
      const local = snapshot(selected);
      let synced = local;
      if (knownMarker === undefined) {
        const rawMarker = storage.getItem(markerKey(selected));
        knownMarker = rawMarker ? JSON.parse(rawMarker) : null;
      }
      const marker = knownMarker;
      if (marker && (typeof marker.revision !== "string" || !marker.saves)) {
        throw new Error("Invalid automatic backup checkpoint.");
      }
      if (backup) validateEditionSaves(backup.saves, selected.date);

      if (backup && !Object.keys(local).length) {
        restoreEditionSaves(storage, selected.scope, selected.date, backup.saves);
        knownMarker = { revision: backup.revision, saves: backup.saves };
        storage.setItem(markerKey(selected), JSON.stringify(knownMarker));
        synced = backup.saves;
        onRestore();
      } else if (backup && same(local, backup.saves)) {
        knownMarker = { revision: backup.revision, saves: backup.saves };
        storage.setItem(markerKey(selected), JSON.stringify(knownMarker));
      } else if (backup && (marker?.revision !== backup.revision ||
          Object.keys(marker.saves).some(key => !Object.hasOwn(local, key)))) {
        onStatus("conflict");
        return;
      } else if (Object.keys(local).length) {
        validateEditionSaves(local, selected.date);
        const revision = await write(selected.uid, selected.date, local, backup?.revision ?? null);
        if (!current(token)) return;
        knownMarker = { revision, saves: local };
        storage.setItem(markerKey(selected), JSON.stringify(knownMarker));
      }
      if (current(token)) {
        if (!same(synced, snapshot(selected))) {
          queued = true;
          onStatus("pending");
        } else {
          onStatus(backup || Object.keys(local).length ? "saved" : "empty");
        }
      }
    } catch (error) {
      if (current(token)) {
        console.error("Automatic progress backup failed:", error);
        onStatus("error");
        schedule(RETRY_INTERVAL_MS);
      }
    }
  }

  return {
    select(uid, scope, date, waitForChange = false) {
      generation++;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      queued = false;
      knownMarker = undefined;
      context = uid && scope && date ? { uid, scope, date } : null;
      if (context) {
        try {
          if (waitForChange) storage.setItem(pauseKey(context), "1");
          paused = storage.getItem(pauseKey(context)) === "1";
          onStatus(paused ? "paused" : "checking");
          if (!paused) schedule(0);
        } catch (error) {
          console.error("Could not read the automatic backup preference:", error);
          context = null;
          onStatus("error");
        }
      }
    },
    changed() {
      if (!context) return;
      if (paused) {
        try {
          storage.removeItem(pauseKey(context));
          paused = false;
        } catch (error) {
          console.error("Could not resume automatic backup:", error);
          onStatus("error");
          return;
        }
      }
      onStatus("pending");
      schedule(BACKUP_INTERVAL_MS);
    },
    retry() {
      if (!context || paused) return;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      onStatus("checking");
      schedule(0);
    },
    async waitForIdle() {
      if (inFlight) await inFlight;
    },
    async flush() {
      if (!context || paused) return;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      if (running) await inFlight;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      if (context) await sync();
    }
  };
}
