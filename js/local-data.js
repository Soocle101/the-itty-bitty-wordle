export function clearLocalGameData(storage) {
  const keysToClear = new Set([
    "dc_dark", "dc_cb", "dc_perf", "dc_guest_name_v1", "dc_player_name_v1",
    "dc_player_id_v1", "dc_valid_words_v1", "dc_valid_words_v2", "dc_welcome_done_v1",
    "dc_last_identity_v1", "dc_evil_mercy"
  ]);
  const datedKey = /^dc_(?:evil_)?(?:ws|links|atlas|results|lb_cache|cw_(?:mini|midi|daily))_\d{4}-\d{2}-\d{2}$/;
  const playerKey = /^dc_save_v1:(?:guest|account:[^:]+):dc_(?:evil_)?(?:ws|links|atlas|results|cw_(?:mini|midi|daily))_\d{4}-\d{2}-\d{2}$/;
  const backupKey = /^dc_auto_backup(?:_paused)?_v1:account:[^:]+:\d{4}-\d{2}-\d{2}$/;
  const evilDebtKey = /^dc_evil_streak_debt_v1:(?:guest|account:[^:]+)$/;
  const keys = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key && (keysToClear.has(key) || datedKey.test(key) || playerKey.test(key) || backupKey.test(key) || evilDebtKey.test(key))) keys.push(key);
  }
  for (const key of keys) storage.removeItem(key);
}
