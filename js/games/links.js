import { showToast, recordGameResult, shareResultText } from "../app.js";

const LEVEL_EMOJI = { 1: "🟨", 2: "🟩", 3: "🟦", 4: "🟪" };

export function initLinks(container, data, dateStr) {
  const storageKey = `dc_links_${dateStr}`;
  const allWords = data.categories.flatMap(c => c.words);
  const wordToLevel = {};
  data.categories.forEach(c => c.words.forEach(w => { wordToLevel[w] = c.level; }));

  let state = JSON.parse(localStorage.getItem(storageKey) || "null");
  if (!state) {
    state = {
      remaining: [...allWords].sort(() => Math.random() - 0.5),
      solved: [],
      history: [],
      mistakes: 0,
      done: false
    };
  }
  if (!Array.isArray(state.history)) state.history = [];
  if (state.solved.length === 4 || state.mistakes >= 4) state.done = true;

  let selected = [];

  function save() { localStorage.setItem(storageKey, JSON.stringify(state)); }

  function buildShareText() {
    const won = state.solved.length === 4 && state.mistakes < 4;
    const rows = state.history.map(guess =>
      guess.map(w => LEVEL_EMOJI[wordToLevel[w]] || "⬜").join("")
    ).join("\n");
    return `The Daily Chronicle — Links (${dateStr}) ${won ? `${4 - state.mistakes}/4 lives` : "X/4"}\n${rows}`;
  }

  function render() {
    container.innerHTML = `
      <div class="links-grid" id="links-grid"></div>
      <div class="links-controls">
        <span>Mistakes remaining: ${"●".repeat(Math.max(0, 4 - state.mistakes))}${"○".repeat(Math.min(4, state.mistakes))}</span>
        <button id="lk-shuffle" ${state.done ? "disabled" : ""}>Shuffle</button>
        <button id="lk-deselect" ${state.done ? "disabled" : ""}>Deselect All</button>
        <button id="lk-submit" class="btn-primary" ${state.done ? "disabled" : ""}>Submit</button>
        <button id="lk-share" class="btn-share ${state.done ? "" : "hidden"}">📤 Share</button>
      </div>
    `;
    const grid = container.querySelector("#links-grid");

    state.solved.forEach(cat => {
      const banner = document.createElement("div");
      banner.className = `solved-banner lvl-${cat.level}`;
      banner.innerHTML = `<div>${cat.title}</div><div style="font-weight:500;font-size:0.84rem;margin-top:2px">${cat.words.join(", ")}</div>`;
      grid.appendChild(banner);
    });

    state.remaining.forEach(word => {
      const card = document.createElement("button");
      card.className = `link-card ${selected.includes(word) ? "selected" : ""}`;
      card.textContent = word;
      card.onclick = () => {
        if (state.done) return;
        if (selected.includes(word)) selected = selected.filter(w => w !== word);
        else if (selected.length < 4) selected.push(word);
        render();
      };
      grid.appendChild(card);
    });

    container.querySelector("#lk-share").onclick = () => shareResultText(buildShareText());
    container.querySelector("#lk-shuffle").onclick = () => {
      if (state.done) return;
      state.remaining.sort(() => Math.random() - 0.5);
      save();
      render();
    };
    container.querySelector("#lk-deselect").onclick = () => {
      if (state.done) return;
      selected = [];
      render();
    };
    container.querySelector("#lk-submit").onclick = async () => {
      const uniqueSel = [...new Set(selected)];
      if (state.done || uniqueSel.length !== 4) return;
      if (!uniqueSel.every(w => state.remaining.includes(w))) return;

      state.history.push([...uniqueSel]);
      const match = data.categories.find(c => c.words.every(w => uniqueSel.includes(w)));
      if (match) {
        state.solved.push(match);
        state.remaining = state.remaining.filter(w => !match.words.includes(w));
        selected = [];
        if (state.solved.length === 4) {
          state.done = true;
          showToast("Links solved!");
          await recordGameResult("links", { solved: true, mistakes: state.mistakes });
        }
      } else {
        const oneAway = data.categories.some(c => c.words.filter(w => uniqueSel.includes(w)).length === 3);
        state.mistakes++;
        showToast(oneAway ? "One away!" : "Not quite.");
        if (state.mistakes >= 4) {
          state.done = true;
          state.solved = [...data.categories];
          state.remaining = [];
          await recordGameResult("links", { solved: false, mistakes: 4 });
        }
      }
      save();
      render();
    };
  }

  render();
}
