import { showToast, recordGameResult } from "../app.js";

export function initLinks(container, data, dateStr) {
  const storageKey = `dc_links_${dateStr}`;
  const allWords = data.categories.flatMap(c => c.words);
  let state = JSON.parse(localStorage.getItem(storageKey) || "null");

  if (!state) {
    state = {
      remaining: [...allWords].sort(() => Math.random() - 0.5),
      solved: [],
      mistakes: 0,
      done: false
    };
  }
  let selected = [];

  function save() { localStorage.setItem(storageKey, JSON.stringify(state)); }

  function render() {
    container.innerHTML = `
      <div class="links-grid" id="links-grid"></div>
      <div class="links-controls">
        <span>Mistakes remaining: ${"●".repeat(4 - state.mistakes)}${"○".repeat(state.mistakes)}</span>
        <button id="lk-shuffle">Shuffle</button>
        <button id="lk-deselect">Deselect All</button>
        <button id="lk-submit" class="btn-primary">Submit</button>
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

    container.querySelector("#lk-shuffle").onclick = () => {
      state.remaining.sort(() => Math.random() - 0.5);
      save();
      render();
    };
    container.querySelector("#lk-deselect").onclick = () => { selected = []; render(); };
    container.querySelector("#lk-submit").onclick = async () => {
      if (state.done || selected.length !== 4) return;
      const match = data.categories.find(c => c.words.every(w => selected.includes(w)));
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
        const oneAway = data.categories.some(c => c.words.filter(w => selected.includes(w)).length === 3);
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
