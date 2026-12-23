import { showToast, recordGameResult, getSavedResults, shareResultText, saveGameState, reportGameStorageError } from "../app.js?v=20261222-43";

const MODE_LABELS = {
  mini: "The Mini",
  midi: "The Midi",
  daily: "Daily Crossword"
};

const EVIL_MODE_LABELS = {
  mini: "Recalled",
  midi: "Recant",
  daily: "Rewrite"
};

export function initCrossword(container, cwData, modeKey, dateStr, storageKey = `dc_cw_${modeKey}_${dateStr}`, options = {}) {
  container._flushCrossword?.();
  clearInterval(container._evilTimer);
  const evilMode = Boolean(options?.evilMode);
  const mercyMode = Boolean(options?.mercyMode);
  const size = cwData.size;
  let state = null;
  try {
    state = JSON.parse(localStorage.getItem(storageKey) || "null");
  } catch (error) { reportGameStorageError(error); }
  if (!state || typeof state !== "object") {
    state = {
      entries: {},
      pencil: {},
      seconds: 0,
      solved: false,
      revealed: false,
      checksUsed: 0,
      lastEditAt: {},
      recanted: false,
      bestPct: 0,
      backslideCount: 0,
      backslideDock: 0,
      gaslit: false
    };
  }
  if (!state.entries || typeof state.entries !== "object") state.entries = {};
  if (!state.pencil || typeof state.pencil !== "object") state.pencil = {};
  if (!state.lastEditAt || typeof state.lastEditAt !== "object") state.lastEditAt = {};
  state.seconds = Number.isFinite(Number(state.seconds)) ? Math.max(0, Number(state.seconds)) : 0;
  state.solved = Boolean(state.solved);
  state.revealed = Boolean(state.revealed);
  state.recanted = Boolean(state.recanted);
  state.bestPct = Number.isFinite(Number(state.bestPct)) ? Number(state.bestPct) : 0;
  state.backslideCount = Number.isFinite(Number(state.backslideCount)) ? Number(state.backslideCount) : 0;
  state.backslideDock = Number.isFinite(Number(state.backslideDock)) ? Number(state.backslideDock) : 0;
  state.gaslit = Boolean(state.gaslit);

  const playableCells = new Set();
  const cellClues = new Map();
  const addCellClue = (r, c, d, cl) => {
    const key = `${r},${c}`;
    playableCells.add(key);
    if (!cellClues.has(key)) cellClues.set(key, { A: null, D: null });
    cellClues.get(key)[d] = cl;
  };
  cwData.across.forEach(cl => {
    for (let i = 0; i < cl.answer.length; i++) addCellClue(cl.row, cl.col + i, "A", cl);
  });
  cwData.down.forEach(cl => {
    for (let i = 0; i < cl.answer.length; i++) addCellClue(cl.row + i, cl.col, "D", cl);
  });

  const savedPrior = getSavedResults(dateStr)?.[modeKey];
  if (savedPrior?.solved) {
    state.solved = true;
    state.revealed = false;
    if (Number.isFinite(Number(savedPrior.seconds))) state.seconds = Math.max(0, Number(savedPrior.seconds));
    for (const cell of playableCells) {
      const [row, col] = cell.split(",").map(Number);
      state.entries[cell] = cwData.grid[row][col];
    }
  }

  function isBlock(r, c) {
    return cwData.grid[r][c] === "#" || !playableCells.has(`${r},${c}`);
  }

  function isEntryFilled(d, cl) {
    if (!cl) return true;
    for (let i = 0; i < cl.answer.length; i++) {
      const r = cl.row + (d === "D" ? i : 0);
      const c = cl.col + (d === "A" ? i : 0);
      if (!state.entries[`${r},${c}`]) return false;
    }
    return true;
  }

  function isCellUnsettled(key) {
    if (!evilMode || (modeKey !== "mini" && modeKey !== "midi")) return false;
    const refs = cellClues.get(key);
    if (!refs || !refs.A || !refs.D) return false;
    return !(isEntryFilled("A", refs.A) && isEntryFilled("D", refs.D));
  }

  function clueTextFor(cl, d) {
    const literal = cl.literalClue || cl.clue;
    if (!evilMode || modeKey !== "midi" || !state.recanted || mercyMode) return literal;
    if (isEntryFilled(d, cl)) return literal;
    return cl.hostileClue || `Misdirection — ${literal}`;
  }

  function computeSimilarity() {
    if (!playableCells.size) return { pct: 100, matches: 0 };
    let matches = 0;
    for (const key of playableCells) {
      const [r, c] = key.split(",").map(Number);
      if (state.entries[key] === cwData.grid[r][c]) matches++;
    }
    return { pct: Math.round((matches / playableCells.size) * 100), matches };
  }

  let activeR = 0, activeC = 0, dir = "A";
  outer: for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!isBlock(r, c)) { activeR = r; activeC = c; break outer; }
    }
  }

  function computeCellSize() {
    const maxAllowed = size === 5 ? 56 : size === 9 ? 42 : size === 13 ? 34 : 30;
    const availWidth = Math.min(window.innerWidth - 24, container.clientWidth - 24, 520);
    const gridChrome = (size + 1) * 1.5 + 5;
    return Math.max(12, Math.min(maxAllowed, Math.floor((availWidth - gridChrome) / size)));
  }

  function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = String(sec % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  const titleLabel = (evilMode ? EVIL_MODE_LABELS[modeKey] : MODE_LABELS[modeKey]) || "Crossword";
  const introLabel = evilMode
    ? (modeKey === "mini"
      ? "Crossings stay unsettled until both words are filled; idle cells decay."
      : modeKey === "midi"
        ? "Check/Reveal may recant unsolved clues. Crossings stay unsettled."
        : "Blind grid. Track similarity % without backsliding.")
    : "Fill the grid using the clues.";

  container.innerHTML = `
    <div class="cw-shell">
      <div class="game-heading cw-heading"><h2>${titleLabel}</h2><p class="game-intro">${introLabel}</p></div>
      <input type="text" class="cw-mobile-input" id="cw-kb-proxy-${modeKey}" aria-label="Type crossword letters" inputmode="text" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" />
      <div class="cw-toolbar">
        <span class="cw-timer-pill" id="cw-timer-${modeKey}">${formatTime(state.seconds)}</span>
        ${evilMode && modeKey === "daily" ? `<span class="cw-timer-pill" id="cw-sim-${modeKey}">Match: 0% · Best: 0%</span>` : ""}
        <button id="cw-pencil-${modeKey}">✏️ Pencil: OFF</button>
        <button id="cw-check-${modeKey}">Check Grid</button>
        <button id="cw-reveal-${modeKey}">Reveal</button>
        <button id="cw-share-${modeKey}" class="btn-share hidden">Share result</button>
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
  const gridEl = container.querySelector(`#cw-grid-${modeKey}`);
  const acrossEl = container.querySelector(`#cw-across-${modeKey}`);
  const downEl = container.querySelector(`#cw-down-${modeKey}`);
  const barEl = container.querySelector(`#cw-bar-${modeKey}`);
  const simEl = container.querySelector(`#cw-sim-${modeKey}`);

  let pencilMode = false;
  let wrongCells = new Set();
  let reconcilingBanner = false;

  // Build static DOM once, store references for O(1) incremental updates
  const numMap = {};
  [...cwData.across, ...cwData.down].forEach(cl => { numMap[`${cl.row},${cl.col}`] = cl.num; });

  const cellNodes = new Map();
  const gridFrag = document.createDocumentFragment();
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const key = `${r},${c}`;
      const cell = document.createElement("div");
      if (isBlock(r, c)) {
        cell.className = "cw-cell block";
      } else {
        cell.className = "cw-cell";
        if (numMap[key]) {
          const numSpan = document.createElement("span");
          numSpan.className = "cw-num";
          numSpan.textContent = numMap[key];
          cell.appendChild(numSpan);
        }
        const valSpan = document.createElement("span");
        valSpan.className = "cw-val";
        cell.appendChild(valSpan);

        cell.onclick = () => {
          if (activeR === r && activeC === c) dir = dir === "A" ? "D" : "A";
          else { activeR = r; activeC = c; }
          if (!state.solved && !state.revealed) proxyInput.focus({ preventScroll: true });
          render();
        };
        cellNodes.set(key, { cell, valSpan });
      }
      gridFrag.appendChild(cell);
    }
  }
  gridEl.appendChild(gridFrag);

  const clueNodes = new Map();
  const clueMeta = new Map();
  function buildClueNodes(el, list, d) {
    const frag = document.createDocumentFragment();
    list.forEach(cl => {
      const item = document.createElement("div");
      item.className = "cw-clue-item";
      item.textContent = `${cl.num}. ${clueTextFor(cl, d)}`;
      item.onclick = () => {
        activeR = cl.row;
        activeC = cl.col;
        dir = d;
        if (!state.solved && !state.revealed) proxyInput.focus({ preventScroll: true });
        render();
      };
      clueNodes.set(`${d}:${cl.num}`, item);
      clueMeta.set(`${d}:${cl.num}`, { cl, d });
      frag.appendChild(item);
    });
    el.appendChild(frag);
  }
  buildClueNodes(acrossEl, cwData.across, "A");
  buildClueNodes(downEl, cwData.down, "D");

  function refreshClueTexts() {
    for (const [key, item] of clueNodes) {
      const meta = clueMeta.get(key);
      if (meta) {
        const nextText = `${meta.cl.num}. ${clueTextFor(meta.cl, meta.d)}`;
        if (item.textContent !== nextText) item.textContent = nextText;
      }
    }
  }

  function applySizing() {
    const cellSize = computeCellSize();
    const fontSize = `${Math.max(12, Math.floor(cellSize * 0.52))}px`;
    gridEl.style.gridTemplateColumns = `repeat(${size}, ${cellSize}px)`;
    for (const child of gridEl.children) {
      child.style.width = `${cellSize}px`;
      child.style.height = `${cellSize}px`;
      child.style.fontSize = fontSize;
    }
  }
  applySizing();

  function updateToolbarState() {
    const locked = state.solved || state.revealed;
    container.querySelector(`#cw-pencil-${modeKey}`).disabled = locked;
    container.querySelector(`#cw-check-${modeKey}`).disabled = locked;
    container.querySelector(`#cw-reveal-${modeKey}`).disabled = locked;
    proxyInput.disabled = locked;
    if (locked && document.activeElement === proxyInput) proxyInput.blur();
    shareBtn.classList.toggle("hidden", !locked);
  }

  clearInterval(container._timer);
  container._timer = setInterval(() => {
    if (!container.classList.contains("active") || state.solved || state.revealed) return;
    state.seconds++;
    const timerEl = container.querySelector(`#cw-timer-${modeKey}`);
    if (timerEl) timerEl.textContent = formatTime(state.seconds);
    if (evilMode && modeKey === "midi" && !mercyMode && state.seconds % 25 === 0) {
      reconcilingBanner = true;
      render();
      setTimeout(() => {
        reconcilingBanner = false;
        if (container.isConnected) render();
      }, 1200);
    }
    if (state.seconds % 5 === 0 && Object.keys(state.entries).length) save();
  }, 1000);

  if (evilMode && (modeKey === "mini" || modeKey === "midi")) {
    container._evilTimer = setInterval(() => {
      if (mercyMode || !container.classList.contains("active") || state.solved || state.revealed) return;
      if (document.querySelector("dialog[open]")) return;
      const now = Date.now();
      let oldestKey = null;
      let oldestAt = Infinity;
      for (const key of Object.keys(state.entries)) {
        if (!isCellUnsettled(key)) continue;
        const editedAt = Number(state.lastEditAt[key] || 0);
        if (editedAt > 0 && now - editedAt > 90000 && editedAt < oldestAt) {
          oldestAt = editedAt;
          oldestKey = key;
        }
      }
      if (oldestKey) {
        delete state.entries[oldestKey];
        delete state.lastEditAt[oldestKey];
        delete state.pencil[oldestKey];
        state.gaslit = true;
        save();
        render();
      }
    }, 15000);
  }

  function save() { saveGameState(storageKey, state); }
  container._flushCrossword = () => {
    if (Object.keys(state.entries).length || state.solved || state.revealed) save();
  };

  function buildShareText() {
    const prefix = evilMode ? "😈" : "🐞";
    if (state.revealed) {
      return `${prefix} ${titleLabel} (${dateStr})\n🔍 Revealed (${formatTime(state.seconds)})`;
    }
    if (evilMode && !state.solved) {
      return `${prefix} ${titleLabel} (${dateStr})\n💀 DNF (${formatTime(state.seconds)})`;
    }
    return `${prefix} ${titleLabel} (${dateStr})\n⏱️ Solved in ${formatTime(state.seconds)}`;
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
    const activeClue = getActiveClue();
    if (reconcilingBanner) {
      barEl.textContent = "Reconciling crossings...";
    } else if (state.revealed) {
      barEl.textContent = "Puzzle Revealed — 0 pts (Board locked)";
    } else if (state.solved) {
      barEl.textContent = `✅ Completed in ${formatTime(state.seconds)}!`;
    } else {
      barEl.textContent = activeClue ? `${activeClue.num}${dir}: ${clueTextFor(activeClue, dir)}` : "";
    }

    if (evilMode && modeKey === "midi") refreshClueTexts();

    if (simEl) {
      const { pct } = computeSimilarity();
      if (pct > state.bestPct) state.bestPct = pct;
      simEl.textContent = `Match: ${pct}% · Best: ${state.bestPct}%`;
    }

    const inWordSet = new Set();
    if (activeClue && !state.revealed && !state.solved) {
      for (let i = 0; i < activeClue.answer.length; i++) {
        const r = activeClue.row + (dir === "D" ? i : 0);
        const c = activeClue.col + (dir === "A" ? i : 0);
        inWordSet.add(`${r},${c}`);
      }
    }

    const activeKey = `${activeR},${activeC}`;
    for (const [key, { cell, valSpan }] of cellNodes) {
      cell.classList.toggle("in-word", inWordSet.has(key));
      cell.classList.toggle("active", !state.revealed && !state.solved && key === activeKey);
      cell.classList.toggle("pencil", Boolean(state.pencil[key]));
      cell.classList.toggle("wrong", !evilMode && wrongCells.has(key));
      cell.classList.toggle("evil-unsettled", isCellUnsettled(key));
      cell.classList.toggle("revealed-cell", Boolean(state.revealed));
      const ch = state.entries[key] || "";
      if (valSpan.textContent !== ch) valSpan.textContent = ch;
    }

    const activeClueKey = activeClue && !state.revealed && !state.solved ? `${dir}:${activeClue.num}` : "";
    for (const [cKey, item] of clueNodes) {
      const meta = clueMeta.get(cKey);
      item.classList.toggle("active", cKey === activeClueKey);
      item.classList.toggle("filled", Boolean(meta && isEntryFilled(meta.d, meta.cl)));
    }

    updateToolbarState();
  }

  function step(delta) {
    let nr = activeR + (dir === "D" ? delta : 0);
    let nc = activeC + (dir === "A" ? delta : 0);
    if (nr >= 0 && nr < size && nc >= 0 && nc < size && !isBlock(nr, nc)) {
      activeR = nr; activeC = nc;
    }
  }

  function updateRewriteTelemetry() {
    if (!evilMode || modeKey !== "daily" || state.revealed) return;
    const { pct } = computeSimilarity();
    if (pct > state.bestPct) {
      state.bestPct = pct;
    } else if (!mercyMode && state.bestPct - pct > 5) {
      state.backslideCount += 1;
      state.backslideDock = Math.min(0.5, Number((state.backslideCount * 0.1).toFixed(2)));
      state.gaslit = true;
    }
  }

  async function checkWin() {
    if (state.solved || state.revealed) return;
    for (const key of playableCells) {
      const [r, c] = key.split(",").map(Number);
      if (String(state.entries[key] || "").toUpperCase() !== String(cwData.grid[r][c] || "").toUpperCase()) return;
    }
    state.solved = true;
    clearInterval(container._timer);
    clearInterval(container._evilTimer);
    save();
    render();
    showToast(`Solved in ${formatTime(state.seconds)}!`);
    await recordGameResult(modeKey, {
      solved: true,
      revealed: false,
      seconds: state.seconds,
      ...(evilMode && modeKey === "daily" ? { backslideDock: state.backslideDock } : {}),
      ...(evilMode ? { gaslit: state.gaslit } : {})
    });
  }

  function applyLetter(ch) {
    if (state.solved || state.revealed) return;
    const k = `${activeR},${activeC}`;
    state.entries[k] = ch.toUpperCase();
    state.lastEditAt[k] = Date.now();
    state.pencil[k] = pencilMode;
    wrongCells.delete(k);
    updateRewriteTelemetry();
    step(1);
    save();
    render();
    checkWin();
  }

  function applyBackspace() {
    if (state.solved || state.revealed) return;
    if (!state.entries[`${activeR},${activeC}`]) step(-1);
    const k = `${activeR},${activeC}`;
    delete state.entries[k];
    delete state.lastEditAt[k];
    delete state.pencil[k];
    wrongCells.delete(k);
    updateRewriteTelemetry();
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

    if (evilMode) {
      if (modeKey === "midi" && !mercyMode) {
        state.recanted = true;
        state.gaslit = true;
        showToast("Unsolved clues recanted.");
      } else if ((modeKey === "mini" || modeKey === "midi") && !mercyMode && state.checksUsed >= 2) {
        const activeClue = getActiveClue();
        if (activeClue) {
          for (let i = 0; i < activeClue.answer.length; i++) {
            const r = activeClue.row + (dir === "D" ? i : 0);
            const c = activeClue.col + (dir === "A" ? i : 0);
            const key = `${r},${c}`;
            const refs = cellClues.get(key);
            const isNonCrossing = !refs?.A || !refs?.D;
            if (isNonCrossing && state.entries[key]) {
              const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
              const idx = alphabet.indexOf(state.entries[key]);
              state.entries[key] = alphabet[(idx + 3) % alphabet.length];
              state.gaslit = true;
              break;
            }
          }
        }
        showToast("Check complete — no errors highlighted.");
      } else {
        showToast("Check complete — no errors highlighted.");
      }
      save();
      render();
      return;
    }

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
    clearInterval(container._timer);
    clearInterval(container._evilTimer);
    if (evilMode && modeKey === "midi" && !mercyMode) state.recanted = true;
    wrongCells.clear();
    for (const k of playableCells) {
      const [r, c] = k.split(",").map(Number);
      state.entries[k] = cwData.grid[r][c];
    }
    save();
    render();
    showToast("Puzzle revealed (0 pts)");
  };

  function applyText(text) {
    for (const letter of text.replace(/[^a-zA-Z]/g, "")) applyLetter(letter);
  }

  let composing = false;
  let justCommitted = null;
  proxyInput.addEventListener("compositionstart", () => { composing = true; });
  proxyInput.addEventListener("compositionend", event => {
    composing = false;
    const text = event.data ?? proxyInput.value;
    proxyInput.value = "";
    applyText(text);
    justCommitted = text;
    setTimeout(() => { justCommitted = null; }, 0);
  });
  proxyInput.addEventListener("input", event => {
    if (composing || event.isComposing) return;
    const text = proxyInput.value;
    proxyInput.value = "";
    if (event.inputType === "deleteContentBackward") {
      applyBackspace();
      return;
    }
    if (justCommitted !== null && text === justCommitted) {
      justCommitted = null;
      return;
    }
    justCommitted = null;
    applyText(text);
  });
  proxyInput.addEventListener("beforeinput", event => {
    if (event.inputType === "deleteContentBackward" && event.cancelable) {
      event.preventDefault();
      applyBackspace();
    }
  });

  if (container._abortCtrl) container._abortCtrl.abort();
  container._abortCtrl = new AbortController();
  const { signal } = container._abortCtrl;
  signal.addEventListener("abort", () => clearInterval(container._evilTimer));
  window.addEventListener("pagehide", container._flushCrossword, { signal });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) container._flushCrossword();
  }, { signal });

  document.addEventListener("keydown", (e) => {
    if (!container.classList.contains("active") || document.body.classList.contains("maintenance-active")) return;
    if (document.querySelector("dialog[open]")) return;
    if (e.target !== proxyInput && e.target?.closest?.("input, textarea, select, [contenteditable='true']")) return;
    const button = e.target?.closest?.("button");
    if (button && (!container.contains(button) || e.key === "Enter" || e.key === " ")) return;
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "ArrowRight") { e.preventDefault(); dir = "A"; step(1); render(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); dir = "A"; step(-1); render(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); dir = "D"; step(1); render(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); dir = "D"; step(-1); render(); }
    else if (e.key === "Backspace") { e.preventDefault(); applyBackspace(); }
    else if (/^[a-zA-Z]$/.test(e.key) && !e.ctrlKey && !e.metaKey) {
      if (document.activeElement !== proxyInput) {
        e.preventDefault();
        applyLetter(e.key);
      }
    }
  }, { signal });

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(applySizing, 100);
  }, { signal });

  render();
  if (!savedPrior && state.solved && !state.revealed && playableCells.size > 0 &&
      [...playableCells].every(key => {
        const [row, col] = key.split(",").map(Number);
        return state.entries[key] === cwData.grid[row][col];
      })) {
    void recordGameResult(modeKey, {
      solved: true, revealed: false, seconds: state.seconds,
      ...(evilMode && modeKey === "daily" ? { backslideDock: state.backslideDock } : {}),
      ...(evilMode ? { gaslit: state.gaslit } : {})
    });
  }
}