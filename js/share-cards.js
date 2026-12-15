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
  }).join("\n");
}

export function crosswordShareGrid(size, playableCells, revealed) {
  return Array.from({ length: size }, (_, row) =>
    Array.from({ length: size }, (_, col) =>
      playableCells.has(`${row},${col}`) ? (revealed ? "⬜" : "🟩") : "⬛"
    ).join("")
  ).join("\n");
}
