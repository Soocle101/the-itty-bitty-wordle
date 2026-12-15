import { showToast, recordGameResult, shareResultText } from "../app.js";

const MODE_LABELS = {
  mini: "The Mini",
  midi: "The Midi",
  daily: "Daily Crossword"
};

export function initCrossword(container, cwData, modeKey, dateStr) {
  const size = cwData.size;
  const storageKey = `dc_cw_${modeKey}_${dateStr}`;
  let state = JSON.parse(localStorage.getItem(storageKey) || "null") || {
    entries: {},
    pencil: {},
    seconds: 0,
    solved: false,
    revealed: false,
    checksUsed: 0
  };

  // Build valid cell set strictly from Across and Down clues so zero orphaned blank boxes exist
  const playableCells = new Set();
  cwData.across.forEach(cl => {
    for (let i = 0; i < cl.answer.length; i++) playableCells.add(`${cl.row},${cl.col + i}`);
  });
  cwData.down.forEach(cl => {
    for (let i = 0; i < cl.answer.length; i++) playableCells.add(`${cl.row + i},${cl.col}`);
  });

  function isBlock(r, c) {
    return cwData.grid[r][c] === "#" || !playableCells.has(`${r},${c}`);
  }

  let activeR = 0, activeC = 0, dir = "A";
  outer: for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!isBlock(r, c)) { activeR = r; activeC = c; break outer; }
    }
  }

  function computeCellSize() {
    const maxAllowed = size === 5 ? 56 : size === 9 ? 42 : size === 13 ? 34 : 30;
    const availWidth = Math.min(window.innerWidth - 56, 520);
    return Math.max(20, Math.min(maxAllowed, Math.floor((availWidth - (size + 1)) / size)));
  }

  let cellSize = computeCellSize();

  function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = String(sec % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  container.innerHTML = `
    <div class="cw-shell">
      <input type="text" class="cw-mobile-input" id="cw-kb-proxy-${modeKey}" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" />
      <div class="cw-toolbar">
        <span class="cw-timer-pill" id="cw-timer-${modeKey}">${formatTime(state.seconds)}</span>
        <button id="cw-pencil-${modeKey}">✏️ Pencil: OFF</button>
        <button id="cw-check-${modeKey}">Check Grid</button>
        <button id="cw-reveal-${modeKey}">Reveal</button>
        <button id="cw-share-${modeKey}" class="btn-share hidden">📤 Share</button>
      </div>
      <div class="cw-clue-bar" id="cw-bar-${modeKey}"></div>
      <div class="cw-layout">
        <div class="cw-grid-wrap">
          <div class="cw-grid" id="cw-grid-${modeKey}"></div>
        </div>
        <div class="cw-clues">
          <div class="cw-clue-list"><h3>ACROSS</h3><div id="cw-across-${modeKey}"></div></div>
          <div class="cw-clue-list"><h3>DOWN</h3><div id="cw-down-${modeKey}"></div></div>
        </div>
      </div>
    </div>
  `;

  const proxyInput = container.querySelector(`#cw-kb-proxy-${modeKey}`);
  const shareBtn = container.querySelector(`#cw-share-${modeKey}`);
  let pencilMode = false;
  let wrongCells = new Set();

  function updateToolbarState() {
    const locked = state.solved || state.revealed;
    container.querySelector(`#cw-pencil-${modeKey}`).disabled = locked;
    container.querySelector(`#cw-check-${modeKey}`).disabled = locked;
    container.querySelector(`#cw-reveal-${modeKey}`).disabled = locked;
    if (locked) shareBtn.classList.remove("hidden");
  }

  clearInterval(container._timer);
  container._timer = setInterval(() => {
    if (!container.classList.contains("active") || state.solved || state.revealed) return;
    state.seconds++;
    const timerEl = container.querySelector(`#cw-timer-${modeKey}`);
    if (timerEl) timerEl.textContent = formatTime(state.seconds);
    if (state.seconds % 5 === 0) save();
  }, 1000);

  function save() { localStorage.setItem(storageKey, JSON.stringify(state)); }

  function buildShareText() {
    const title = MODE_LABELS[modeKey] || "Crossword";
    if (state.revealed) {
      return `The Daily Chronicle — ${title} (${dateStr})\n🔍 Revealed (${formatTime(state.seconds)})`;
    }
    const checkNote = state.checksUsed ? ` · ${state.checksUsed} check${state.checksUsed > 1 ? "s" : ""}` : " · Clean solve";
    return `The Daily Chronicle — ${title} (${dateStr})\n⏱️ Solved in ${formatTime(state.seconds)}${checkNote}`;
  }

  shareBtn.onclick = () => shareResultText(buildShareText());

  function getActiveClue() {
    const list = dir === "A" ? cwData.across : cwData.down;
    let found = list.find(cl => {
      const len = cl.answer.length;
      if (dir === "A") return cl.row === activeR && activeC >= cl.col && activeC < cl.col + len;
      return cl.col === activeC && activeR >= cl.row && activeR < cl.row + len;
    });
    if (!found) {
      const altList = dir === "A" ? cwData.down : cwData.across;
      const alt = altList.find(cl => {
        const len = cl.answer.length;
        if (dir === "D") return cl.row === activeR && activeC >= cl.col && activeC < cl.col + len;
        return cl.col === activeC && activeR >= cl.row && activeR < cl.row + len;
      });
      if (alt) {
        dir = dir === "A" ? "D" : "A";
        found = alt;
      }
    }
    return found;
  }

  function render() {
    cellSize = computeCellSize();
    const gridEl = container.querySelector(`#cw-grid-${modeKey}`);
    const acrossEl = container.querySelector(`#cw-across-${modeKey}`);
    const downEl = container.querySelector(`#cw-down-${modeKey}`);
    const barEl = container.querySelector(`#cw-bar-${modeKey}`);

    gridEl.style.gridTemplateColumns = `repeat(${size}, ${cellSize}px)`;

    const numMap = {};
    [...cwData.across, ...cwData.down].forEach(cl => { numMap[`${cl.row},${cl.col}`] = cl.num; });

    const activeClue = getActiveClue();
    if (state.revealed) {
      barEl.textContent = "Puzzle Revealed — 0 pts (Board locked)";
    } else if (state.solved) {
      barEl.textContent = `✅ Completed in ${formatTime(state.seconds)}!`;
    } else {
      barEl.textContent = activeClue ? `${activeClue.num}${dir}: ${activeClue.clue}` : "";
    }

    const inWordSet = new Set();
    if (activeClue && !state.revealed && !state.solved) {
      for (let i = 0; i < activeClue.answer.length; i++) {
        const r = activeClue.row + (dir === "D" ? i : 0);
        const c = activeClue.col + (dir === "A" ? i : 0);
        inWordSet.add(`${r},${c}`);
      }
    }

    gridEl.innerHTML = "";
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const key = `${r},${c}`;
        const cell = document.createElement("div");
        cell.style.width = `${cellSize}px`;
        cell.style.height = `${cellSize}px`;
        cell.style.fontSize = `${Math.max(12, Math.floor(cellSize * 0.52))}px`;
        if (isBlock(r, c)) {
          cell.className = "cw-cell block";
        } else {
          cell.className = "cw-cell";
          if (inWordSet.has(key)) cell.classList.add("in-word");
          if (!state.revealed && !state.solved && r === activeR && c === activeC) cell.classList.add("active");
          if (state.pencil[key]) cell.classList.add("pencil");
          if (wrongCells.has(key)) cell.classList.add("wrong");
          if (state.revealed) cell.classList.add("revealed-cell");
          if (numMap[key]) cell.innerHTML = `<span class="cw-num">${numMap[key]}</span>`;
          cell.append(state.entries[key] || "");
          cell.onclick = () => {
            if (activeR === r && activeC === c) dir = dir === "A" ? "D" : "A";
            else { activeR = r; activeC = c; }
            if (!state.solved && !state.revealed) proxyInput.focus({ preventScroll: true });
            render();
          };
        }
        gridEl.appendChild(cell);
      }
    }

    const renderClueList = (el, list, d) => {
      el.innerHTML = "";
      list.forEach(cl => {
        const item = document.createElement("div");
        item.className = `cw-clue-item ${activeClue === cl && dir === d && !state.revealed && !state.solved ? "active" : ""}`;
        item.textContent = `${cl.num}. ${cl.clue}`;
        item.onclick = () => {
          activeR = cl.row;
          activeC = cl.col;
          dir = d;
          if (!state.solved && !state.revealed) proxyInput.focus({ preventScroll: true });
          render();
        };
        el.appendChild(item);
      });
    };
    renderClueList(acrossEl, cwData.across, "A");
    renderClueList(downEl, cwData.down, "D");
    updateToolbarState();
  }

  function step(delta) {
    let nr = activeR + (dir === "D" ? delta : 0);
    let nc = activeC + (dir === "A" ? delta : 0);
    if (nr >= 0 && nr < size && nc >= 0 && nc < size && !isBlock(nr, nc)) {
      activeR = nr; activeC = nc;
    }
  }

  async function checkWin() {
    if (state.solved || state.revealed) return;
    for (const key of playableCells) {
      const [r, c] = key.split(",").map(Number);
      if (state.entries[key] !== cwData.grid[r][c]) return;
    }
    state.solved = true;
    save();
    updateToolbarState();
    showToast(`Solved in ${formatTime(state.seconds)}!`);
    await recordGameResult(modeKey, { solved: true, revealed: false, seconds: state.seconds });
  }

  function applyLetter(ch) {
    if (state.solved || state.revealed) return;
    const k = `${activeR},${activeC}`;
    state.entries[k] = ch.toUpperCase();
    state.pencil[k] = pencilMode;
    wrongCells.delete(k);
    step(1);
    save();
    render();
    checkWin();
  }

  function applyBackspace() {
    if (state.solved || state.revealed) return;
    const k = `${activeR},${activeC}`;
    if (state.entries[k]) delete state.entries[k];
    else { step(-1); delete state.entries[`${activeR},${activeC}`]; }
    wrongCells.delete(k);
    save();
    render();
  }

  container.querySelector(`#cw-pencil-${modeKey}`).onclick = (e) => {
    if (state.solved || state.revealed) return;
    pencilMode = !pencilMode;
    e.target.textContent = `✏️ Pencil: ${pencilMode ? "ON" : "OFF"}`;
  };

  container.querySelector(`#cw-check-${modeKey}`).onclick = () => {
    if (state.solved || state.revealed) return;
    state.checksUsed = (state.checksUsed || 0) + 1;
    wrongCells.clear();
    for (const k of playableCells) {
      const [r, c] = k.split(",").map(Number);
      if (state.entries[k] && state.entries[k] !== cwData.grid[r][c]) {
        wrongCells.add(k);
      }
    }
    save();
    render();
  };

  container.querySelector(`#cw-reveal-${modeKey}`).onclick = () => {
    if (state.solved || state.revealed) return;
    if (!confirm("Reveal the entire crossword? This locks the board and awards 0 leaderboard points.")) return;
    state.revealed = true;
    state.solved = false;
    state.pencil = {};
    wrongCells.clear();
    for (const k of playableCells) {
      const [r, c] = k.split(",").map(Number);
      state.entries[k] = cwData.grid[r][c];
    }
    save();
    render();
    showToast("Puzzle revealed (0 pts)");
  };

  proxyInput.addEventListener("input", () => {
    const val = proxyInput.value.replace(/[^a-zA-Z]/g, "");
    proxyInput.value = "";
    if (val) applyLetter(val[val.length - 1]);
  });

  if (container._abortCtrl) container._abortCtrl.abort();
  container._abortCtrl = new AbortController();
  const { signal } = container._abortCtrl;

  document.addEventListener("keydown", (e) => {
    if (!container.classList.contains("active")) return;
    if (document.activeElement && document.activeElement.tagName === "INPUT" && document.activeElement !== proxyInput) return;
    if (e.key === "ArrowRight") { e.preventDefault(); dir = "A"; step(1); render(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); dir = "A"; step(-1); render(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); dir = "D"; step(1); render(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); dir = "D"; step(-1); render(); }
    else if (e.key === "Backspace") { e.preventDefault(); applyBackspace(); }
    else if (/^[a-zA-Z]$/.test(e.key) && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      applyLetter(e.key);
    }
  }, { signal });

  window.addEventListener("resize", () => {
    if (container.classList.contains("active")) render();
  }, { signal });

  render();
}
