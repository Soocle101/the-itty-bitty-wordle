import { showToast, recordGameResult } from "../app.js";

export function initWordsmith(container, data, dateStr) {
  const answer = data.answer.toUpperCase();
  const validSet = new Set(data.validWords.map(w => w.toUpperCase()));
  const storageKey = `dc_ws_${dateStr}`;
  let state = JSON.parse(localStorage.getItem(storageKey) || '{"guesses":[],"done":false}');
  let current = "";

  container.innerHTML = `
    <div class="ws-board" id="ws-board"></div>
    <div class="ws-kb" id="ws-kb"></div>
  `;

  const board = container.querySelector("#ws-board");
  const kb = container.querySelector("#ws-kb");

  function save() { localStorage.setItem(storageKey, JSON.stringify(state)); }

  function scoreGuess(guess) {
    const res = Array(5).fill("absent");
    const counts = {};
    for (const ch of answer) counts[ch] = (counts[ch] || 0) + 1;
    for (let i = 0; i < 5; i++) {
      if (guess[i] === answer[i]) { res[i] = "correct"; counts[guess[i]]--; }
    }
    for (let i = 0; i < 5; i++) {
      if (res[i] === "absent" && counts[guess[i]] > 0) { res[i] = "present"; counts[guess[i]]--; }
    }
    return res;
  }

  function render() {
    board.innerHTML = "";
    const keyColors = {};
    for (let r = 0; r < 6; r++) {
      const rowEl = document.createElement("div");
      rowEl.className = "ws-row";
      const word = state.guesses[r] || (r === state.guesses.length ? current : "");
      const colors = state.guesses[r] ? scoreGuess(state.guesses[r]) : [];
      for (let c = 0; c < 5; c++) {
        const tile = document.createElement("div");
        tile.className = "ws-tile";
        tile.textContent = word[c] || "";
        if (colors[c]) {
          tile.classList.add(colors[c]);
          const ch = word[c];
          if (colors[c] === "correct" || (colors[c] === "present" && keyColors[ch] !== "correct") || !keyColors[ch]) {
            keyColors[ch] = colors[c];
          }
        }
        rowEl.appendChild(tile);
      }
      board.appendChild(rowEl);
    }

    const rows = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"];
    kb.innerHTML = "";
    rows.forEach((letters, idx) => {
      const rEl = document.createElement("div");
      rEl.className = "kb-row";
      if (idx === 2) rEl.appendChild(makeKey("ENTER"));
      for (const ch of letters) rEl.appendChild(makeKey(ch, keyColors[ch]));
      if (idx === 2) rEl.appendChild(makeKey("⌫"));
      kb.appendChild(rEl);
    });
  }

  function makeKey(label, colorClass = "") {
    const btn = document.createElement("button");
    btn.className = `kb-key ${colorClass}`;
    btn.textContent = label;
    btn.onclick = () => handleInput(label);
    return btn;
  }

  async function handleInput(key) {
    if (state.done) return;
    if (key === "⌫" || key === "BACKSPACE") {
      current = current.slice(0, -1);
    } else if (key === "ENTER") {
      if (current.length < 5) return showToast("Not enough letters");
      if (!validSet.has(current)) return showToast("Not in word list");
      state.guesses.push(current);
      if (current === answer) {
        state.done = true;
        showToast(`Solved in ${state.guesses.length}/6!`);
        await recordGameResult("wordsmith", { solved: true, guesses: state.guesses.length });
      } else if (state.guesses.length === 6) {
        state.done = true;
        showToast(`Answer: ${answer}`);
        await recordGameResult("wordsmith", { solved: false, guesses: 6 });
      }
      current = "";
      save();
    } else if (/^[A-Z]$/.test(key) && current.length < 5) {
      current += key;
    }
    render();
  }

  window.onkeydown = (e) => {
    if (!container.classList.contains("active") || e.ctrlKey || e.metaKey) return;
    if (document.activeElement.tagName === "INPUT") return;
    const k = e.key.toUpperCase();
    if (k === "BACKSPACE" || k === "ENTER" || /^[A-Z]$/.test(k)) handleInput(k);
  };

  render();
}
