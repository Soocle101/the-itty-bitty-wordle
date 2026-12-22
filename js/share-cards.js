const SHARE_SYMBOLS = new Set(["🟩", "🟨", "⬛", "⬜", "🟧", "🟥", "🟦", "🟪"]);

export function cleanShareGrid(value) {
  if (typeof value !== "string" || value.length > 1024) return "";
  const rows = value.split("\n");
  if (!rows.length || rows.length > 300 ||
      rows.some(row => !row || [...row].some(symbol => !SHARE_SYMBOLS.has(symbol)))) return "";
  return value;
}

export function linksGuessRow(words, categories) {
  const colors = ["🟨", "🟩", "🟦", "🟪"];
  const symbols = words.map(word => {
    const category = categories.find(item => item.words.includes(word));
    return category ? colors[(category.level || 1) - 1] : undefined;
  });
  return symbols.length === 4 && symbols.every(Boolean) ? symbols.join("") : "";
}

export function atlasGuessGrid(guesses, targetCode) {
  return guesses.map(guess => {
    if (guess.code === targetCode) return "🟩";
    if (guess.km < 500) return "🟥";
    if (guess.km < 2000) return "🟧";
    if (guess.km < 5000) return "🟨";
    return "⬜";
  }).join("");
}

export function formatAtlasShareGrid(value) {
  return cleanShareGrid(value).replace(/\n/g, "");
}

export function formatGameScorecards(date, results) {
  const cards = [];
  const add = (title, result, summary, grid = cleanShareGrid(result?.share)) => {
    if (!result) return;
    cards.push([`🐞 ${title} (${date}) — ${summary}`, ...(grid ? [grid] : ["Emoji history unavailable"])].join("\n"));
  };
  if (results?.wordsmith) {
    const r = results.wordsmith;
    add("Wordsmith", r, r.solved ? `${r.guesses ?? "?"}/6` : "X/6");
  }
  if (results?.links) {
    const r = results.links;
    add("Links", r, r.solved ? `${Number.isFinite(r.mistakes) ? 4 - r.mistakes : "?"}/4 lives left` : "not solved");
  }
  for (const [key, title] of [["mini", "The Mini"], ["midi", "The Midi"], ["daily", "Daily Crossword"]]) {
    const r = results?.[key];
    if (r?.solved) cards.push(`🐞 ${title} (${date}) — ⏱️ ${r.seconds}s`);
  }
  if (results?.atlas?.solved) {
    const r = results.atlas;
    const grid = formatAtlasShareGrid(r.share);
    add("Atlas", r, `${r.guesses ?? "?"} ${r.guesses === 1 ? "guess" : "guesses"} 🌍`, grid);
    if (grid) cards.push("🟥 <500 km · 🟧 <2,000 km · 🟨 <5,000 km · ⬜ farther · 🟩 found\nDistances use country reference points.");
  }
  return cards;
}

export function formatEvilFullDayCard(date, results = {}, multiplier = 1.0, options = {}) {
  const games = [
    ["wordsmith", "Absurdle"],
    ["links", "Unlinked"],
    ["mini", "Recalled"],
    ["midi", "Recant"],
    ["daily", "Rewrite"],
    ["atlas", "Unknown"]
  ];
  let baseScore = 0;
  if (results.wordsmith?.solved) baseScore += Math.max(50, 160 - (results.wordsmith.guesses || 6) * 15);
  if (results.links?.solved) baseScore += Math.max(60, 150 - (results.links.mistakes || 0) * 20);
  if (results.mini?.solved) baseScore += Math.max(50, 150 - Math.floor((results.mini.seconds || 0) / 3));
  if (results.midi?.solved) baseScore += Math.max(75, 200 - Math.floor((results.midi.seconds || 0) / 6));
  if (results.daily?.solved) baseScore += Math.max(100, 300 - Math.floor((results.daily.seconds || 0) / 10));
  if (results.atlas?.solved) baseScore += Math.max(50, 160 - (results.atlas.guesses || 1) * 12);
  const mult = Number(multiplier) || 1.0;
  const pts = Math.round(baseScore * mult);

  const solvedCount = games.filter(([k]) => Boolean(results?.[k]?.solved)).length;
  const anyGaslit = games.some(([k]) => Boolean(results?.[k]?.gaslit));
  const sweepBadge = solvedCount === games.length ? " 🏆 6/6 SWEEP" : "";
  const mercyTag = options?.mercyMode ? " · 🕊️ Mercy" : "";
  const debtTag = Number.isFinite(Number(options?.streakDebt)) && Number(options.streakDebt) > 0
    ? ` · 💀 Debt: ${Number(options.streakDebt)}`
    : "";

  const lines = [
    `😈 the evil bitty (${date})${sweepBadge}`,
    `⚡ ${pts} pts (×${mult.toFixed(2)})${mercyTag}${debtTag}`,
    ""
  ];

  for (const [key, label] of games) {
    const r = results?.[key];
    let status = "DNF";
    if (r?.solved) {
      if (key === "wordsmith") status = `${r.guesses ?? "?"}/6`;
      else if (key === "links") status = `${4 - (r.mistakes ?? 0)}/4 lives`;
      else if (key === "atlas") status = `${r.guesses ?? "?"} ${r.guesses === 1 ? "guess" : "guesses"}`;
      else status = `⏱️ ${r.seconds ?? 0}s`;
    } else if (r) {
      status = r.gaslit ? "DNF · GASLIT" : "DNF";
    }
    const gaslitBadge = r?.solved && r?.gaslit ? " (GASLIT)" : "";
    lines.push(`• ${label}: ${status}${gaslitBadge}`);
  }
  if (anyGaslit) lines.push("", "🕯️ Status: GASLIT");
  return lines.join("\n");
}

