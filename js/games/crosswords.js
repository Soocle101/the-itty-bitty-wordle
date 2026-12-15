import { showToast, recordGameResult } from "../app.js";

export function initCrossword(container, cwData, modeKey, dateStr) {
  const size = cwData.size;
  const storageKey = `dc_cw_${modeKey}_${dateStr}`;
  let state = JSON.parse(localStorage.getItem(storageKey) || "null") || {
    entries: {},
    pencil: {},
    seconds: 0,
    solved: false
  };

  let activeR = 0, activeC = 0, dir = "A";
  outer: for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (cwData.grid[r][c] !== "#") { activeR = r; activeC = c; break outer; }
    }
  }

  const cellSize = size === 5 ? 54 : size === 9 ? 40 : size === 13 ? 32 : 28;

  container.innerHTML = `
    <div class="cw-toolbar">
      <strong id="cw-timer-${modeKey}">0:00</strong>
      <button id="cw-pencil-${modeKey}">✏️ Pencil: OFF</button>
      <button id="cw-check-${modeKey}">Check Grid</button>
      <button id="cw-reveal-${modeKey}">Reveal</button>
    </div>
    <div class="cw-clue-bar" id="cw-bar-${modeKey}"></div>
    <div class="cw-layout">
      <div class="cw-grid" id="cw-grid-${modeKey}" style="grid-template-columns:repeat(${size},${cellSize}px)"></div>
      <div class="cw-clues">
        <div class="cw-clue-list"><h3>ACROSS</h3><div id="cw-across-${modeKey}"></div></div>
        <div class="cw-clue-list"><h3>DOWN</h3><div id="cw-down-${modeKey}"></div></div>
      </div>
    </div>
  `;

  let pencilMode = false;
  let wrongCells = new Set();

  clearInterval(container._timer);
  container._timer = setInterval(() => {
    if (!container.classList.contains("active") || state.solved) return;
    state.seconds++;
    const m = Math.floor(state.seconds / 60);
    const s = String(state.seconds % 60).padStart(2, "0");
    container.querySelector(`#cw-timer-${modeKey}`).textContent = `${m}:${s}`;
    if (state.seconds % 5 === 0) save();
  }, 1000);

  function save() { localStorage.setItem(storageKey, JSON.stringify(state)); }

  function getActiveClue() {
    const list = dir === "A" ? cwData.across : cwData.down;
    return list.find(cl => {
      const len = cl.answer.length;
      if (dir === "A") return cl.row === activeR && activeC >= cl.col && activeC < cl.col + len;
      return cl.col === activeC && activeR >= cl.row && activeR < cl.row + len;
    });
  }

  function render() {
    const gridEl = container.querySelector(`#cw-grid-${modeKey}`);
    const acrossEl = container.querySelector(`#cw-across-${modeKey}`);
    const downEl = container.querySelector(`#cw-down-${modeKey}`);
    const barEl = container.querySelector(`#cw-bar-${modeKey}`);

    const numMap = {};
    [...cwData.across, ...cwData.down].forEach(cl => { numMap[`${cl.row},${cl.col}`] = cl.num; });

    const activeClue = getActiveClue();
    barEl.textContent = activeClue ? `${activeClue.num}${dir}: ${activeClue.clue}` : "";

    const inWordSet = new Set();
    if (activeClue) {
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
        cell.style.fontSize = `${Math.floor(cellSize * 0.52)}px`;
        if (cwData.grid[r][c] === "#") {
          cell.className = "cw-cell block";
        } else {
          cell.className = "cw-cell";
          if (inWordSet.has(key)) cell.classList.add("in-word");
          if (r === activeR && c === activeC) cell.classList.add("active");
          if (state.pencil[key]) cell.classList.add("pencil");
          if (wrongCells.has(key)) cell.classList.add("wrong");
          if (numMap[key]) cell.innerHTML = `<span class="cw-num">${numMap[key]}</span>`;
          cell.append(state.entries[key] || "");
          cell.onclick = () => {
            if (activeR === r && activeC === c) dir = dir === "A" ? "D" : "A";
            else { activeR = r; activeC = c; }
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
        item.className = `cw-clue-item ${activeClue === cl && dir === d ? "active" : ""}`;
        item.textContent = `${cl.num}. ${cl.clue}`;
        item.onclick = () => { activeR = cl.row; activeC = cl.col; dir = d; render(); };
        el.appendChild(item);
      });
    };
    renderClueList(acrossEl, cwData.across, "A");
    renderClueList(downEl, cwData.down, "D");
  }

  function step(delta) {
    let nr = activeR + (dir === "D" ? delta : 0);
    let nc = activeC + (dir === "A" ? delta : 0);
    if (nr >= 0 && nr < size && nc >= 0 && nc < size && cwData.grid[nr][nc] !== "#") {
      activeR = nr; activeC = nc;
    }
  }

  async function checkWin() {
    if (state.solved) return;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (cwData.grid[r][c] !== "#" && state.entries[`${r},${c}`] !== cwData.grid[r][c]) return;
      }
    }
    state.solved = true;
    save();
    showToast(`Solved in ${state.seconds}s!`);
    await recordGameResult(modeKey, { solved: true, seconds: state.seconds });
  }

  container.querySelector(`#cw-pencil-${modeKey}`).onclick = (e) => {
    pencilMode = !pencilMode;
    e.target.textContent = `✏️ Pencil: ${pencilMode ? "ON" : "OFF"}`;
  };
  container.querySelector(`#cw-check-${modeKey}`).onclick = () => {
    wrongCells.clear();
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const k = `${r},${c}`;
        if (cwData.grid[r][c] !== "#" && state.entries[k] && state.entries[k] !== cwData.grid[r][c]) {
          wrongCells.add(k);
        }
      }
    }
    render();
  };
  container.querySelector(`#cw-reveal-${modeKey}`).onclick = () => {
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (cwData.grid[r][c] !== "#") state.entries[`${r},${c}`] = cwData.grid[r][c];
      }
    }
    save(); render();
  };

  document.addEventListener("keydown", (e) => {
    if (!container.classList.contains("active") || document.activeElement.tagName === "INPUT") return;
    if (e.key === "ArrowRight") { dir = "A"; step(1); render(); }
    else if (e.key === "ArrowLeft") { dir = "A"; step(-1); render(); }
    else if (e.key === "ArrowDown") { dir = "D"; step(1); render(); }
    else if (e.key === "ArrowUp") { dir = "D"; step(-1); render(); }
    else if (e.key === "Backspace") {
      const k = `${activeR},${activeC}`;
      if (state.entries[k]) delete state.entries[k];
      else { step(-1); delete state.entries[`${activeR},${activeC}`]; }
      wrongCells.delete(k);
      save(); render();
    } else if (/^[a-zA-Z]$/.test(e.key)) {
      const k = `${activeR},${activeC}`;
      state.entries[k] = e.key.toUpperCase();
      state.pencil[k] = pencilMode;
      wrongCells.delete(k);
      step(1);
      save(); render(); checkWin();
    }
  });

  render();
}
