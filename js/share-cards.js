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

export function crosswordShareGrid(size, playableCells, revealed) {
  return Array.from({ length: size }, (_, row) =>
    Array.from({ length: size }, (_, col) =>
      playableCells.has(`${row},${col}`) ? (revealed ? "⬜" : "🟩") : "⬛"
    ).join("")
  ).join("\n");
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
    if (r?.solved) add(title, r, `⏱️ ${r.seconds}s`);
  }
  if (results?.atlas?.solved) {
    const r = results.atlas;
    const grid = formatAtlasShareGrid(r.share);
    add("Atlas", r, `${r.guesses ?? "?"} ${r.guesses === 1 ? "guess" : "guesses"} 🌍`, grid);
    if (grid) cards.push("🟥 <500 km · 🟧 <2,000 km · 🟨 <5,000 km · ⬜ farther · 🟩 found\nDistances use country reference points.");
  }
  return cards;
}
