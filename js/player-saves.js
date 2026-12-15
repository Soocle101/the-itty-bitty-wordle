const LEGACY_KEY = /^dc_(?:ws|links|atlas|results|cw_(?:mini|midi|daily))_\d{4}-\d{2}-\d{2}$/;
const PREFIX = "dc_save_v1:";

export function playerScope(user) {
  return user && !user.isAnonymous ? `account:${encodeURIComponent(user.uid)}` : "guest";
}

export function playerSaveKey(scope, key) {
  if (!LEGACY_KEY.test(key)) throw new Error("Invalid puzzle save key");
  return `${PREFIX}${scope}:${key}`;
}

export function importSaves(storage, sourceScope, targetScope) {
  if (sourceScope === targetScope) throw new Error("Cannot import saves into the same profile");
  const grouped = new Map();
  const existingDates = new Set();
  const targetPrefix = `${PREFIX}${targetScope}:`;
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(targetPrefix) && LEGACY_KEY.test(key.slice(targetPrefix.length))) {
      existingDates.add(key.slice(-10));
    }
  }
  for (let i = 0; i < storage.length; i++) {
    const storedKey = storage.key(i);
    const prefix = sourceScope === "legacy" ? "" : `${PREFIX}${sourceScope}:`;
    if (!storedKey?.startsWith(prefix)) continue;
    const key = storedKey.slice(prefix.length);
    if (!LEGACY_KEY.test(key)) continue;
    const date = key.slice(-10);
    if (!existingDates.has(date)) {
      if (!grouped.has(date)) grouped.set(date, []);
      grouped.get(date).push([playerSaveKey(targetScope, key), storage.getItem(storedKey)]);
    }
  }
  for (const entries of grouped.values()) {
    for (const [key, value] of entries) storage.setItem(key, value);
  }
  return grouped.size;
}

export function resultDates(storage, scope) {
  const prefix = `${PREFIX}${scope}:dc_results_`;
  const dates = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(prefix)) dates.push(key.slice(prefix.length));
  }
  return dates;
}
