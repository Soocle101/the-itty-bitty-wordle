import { recordGameResult, getSavedResults, showToast, shareResultText, saveGameState, reportGameStorageError } from "../app.js?v=20261222-34";
import { cleanShareGrid } from "../share-cards.js?v=20261222-34";
import { loadWordsmithDictionary } from "../wordsmith-dictionary.js?v=20261222-34";

const MAX_GUESSES = 6;
const WORD_LEN = 5;
const KEY_ROWS = [
  ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
  ["ENTER", "Z", "X", "C", "V", "B", "N", "M", "⌫"]
];

export function evaluateGuess(guess, answer) {
  const res = Array(WORD_LEN).fill("absent");
  const pool = {};
  for (let i = 0; i < WORD_LEN; i++) {
    if (guess[i] === answer[i]) {
      res[i] = "correct";
    } else {
      pool[answer[i]] = (pool[answer[i]] || 0) + 1;
    }
  }
  for (let i = 0; i < WORD_LEN; i++) {
    if (res[i] === "correct") continue;
    if (pool[guess[i]] > 0) {
      res[i] = "present";
      pool[guess[i]]--;
    }
  }
  return res;
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function bucketAbsurdleCandidates(guess, candidates) {
  const buckets = new Map();
  for (const cand of candidates) {
    const pattern = evaluateGuess(guess, cand);
    const key = pattern.join(",");
    let entry = buckets.get(key);
    if (!entry) {
      entry = { pattern, words: [], correctCount: pattern.filter(m => m === "correct").length };
      buckets.set(key, entry);
    }
    entry.words.push(cand);
  }
  let best = null;
  for (const entry of buckets.values()) {
    if (!best) {
      best = entry;
      continue;
    }
    if (entry.words.length > best.words.length) {
      best = entry;
    } else if (entry.words.length === best.words.length && entry.correctCount < best.correctCount) {
      best = entry;
    }
  }
  return best || { pattern: Array(WORD_LEN).fill("absent"), words: [...candidates], correctCount: 0 };
}

export function computeAbsurdleLie(pattern, dateStr, sessionId, turn) {
  const next = [...pattern];
  const lieIdx = hashString(`${dateStr}|${sessionId}|${turn}`) % WORD_LEN;
  const states = ["absent", "present", "correct"];
  const curIdx = states.indexOf(next[lieIdx]);
  next[lieIdx] = states[(curIdx + 1) % states.length];
  return { pattern: next, lieIdx };
}

export function initWordsmith(container, puzzle, dateStr, storageKey = `dc_ws_${dateStr}`, options = {}) {
  container._wordsmithAbortCtrl?.abort();
  container._wordsmithAbortCtrl = new AbortController();
  const { signal } = container._wordsmithAbortCtrl;
  const evilMode = Boolean(options?.evilMode);
  const mercyMode = Boolean(options?.mercyMode);
  const answer = (puzzle?.answer || "").toUpperCase();
  const validSet = new Set((puzzle?.validWords || []).map(w => w.toUpperCase()));
  if (answer) validSet.add(answer);
  let dictionaryReady = false;
  let dictionaryFailed = false;

  const savedPrior = getSavedResults(dateStr)?.wordsmith;

  let state = {
    guesses: [],
    current: "",
    solved: false,
    over: false,
    sessionId: `${dateStr}-${Math.random().toString(36).slice(2, 10)}`,
    candidates: null,
    rowEvals: [],
    retconApplied: false,
    retconCell: null,
    gaslit: false
  };

  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (raw && Array.isArray(raw.guesses)) {
      state = { ...state, ...raw };
    }
  } catch (error) { reportGameStorageError(error); }
  state.guesses = state.guesses
    .filter(word => typeof word === "string" && /^[A-Z]{5}$/i.test(word))
    .slice(0, MAX_GUESSES)
    .map(word => word.toUpperCase());
  state.current = typeof state.current === "string"
    ? state.current.toUpperCase().replace(/[^A-Z]/g, "").slice(0, WORD_LEN)
    : "";
  state.solved = Boolean(state.solved);
  state.over = Boolean(state.over) || state.guesses.length >= MAX_GUESSES;
  if (!Array.isArray(state.rowEvals)) state.rowEvals = [];
  if (evilMode && !Array.isArray(state.candidates)) {
    state.candidates = [...validSet];
  }

  if (savedPrior) {
    state.solved = Boolean(savedPrior.solved);
    state.over = true;
  }

  const titleText = evilMode ? "Absurdle" : "Wordsmith";
  const introText = evilMode
    ? (mercyMode
      ? "Adversarial word pool (Mercy Mode: no lies or retcons)."
      : "Adversarial word pool. One tile per row lies; earlier rows may retcon.")
    : "Guess the five-letter word in six tries.";

  container.innerHTML = `
    <div class="game-card wordsmith-card">
      <div class="game-toolbar">
        <div class="game-heading"><h2>${titleText}</h2><p class="game-intro">${introText}</p><p class="game-intro colorblind-key">★ Correct position · ◆ In the word, wrong position</p></div>
        <div class="toolbar-actions">
          <button type="button" id="ws-share-btn" class="btn-secondary hidden">Share result</button>
        </div>
      </div>
      <div id="ws-board" class="ws-board" aria-label="${titleText} grid"></div>
      <div id="ws-status" class="game-status"></div>
      <div id="ws-keyboard" class="ws-keyboard"></div>
    </div>
  `;

  const boardEl = container.querySelector("#ws-board");
  const statusEl = container.querySelector("#ws-status");
  const kbEl = container.querySelector("#ws-keyboard");
  const shareBtn = container.querySelector("#ws-share-btn");
  let keyboardSignature = null;

  function persistState() {
    saveGameState(storageKey, {
      guesses: state.guesses,
      current: state.current,
      solved: state.solved,
      over: state.over,
      ...(evilMode ? {
        sessionId: state.sessionId,
        ...(Array.isArray(state.candidates) && state.candidates.length <= 1500 ? { candidates: state.candidates } : {}),
        rowEvals: state.rowEvals,
        retconApplied: state.retconApplied,
        retconCell: state.retconCell,
        gaslit: state.gaslit
      } : {})
    });
  }

  function evalsForRow(r) {
    if (evilMode && Array.isArray(state.rowEvals[r]) && state.rowEvals[r].length === WORD_LEN) {
      return state.rowEvals[r];
    }
    const target = evilMode && Array.isArray(state.candidates) && state.candidates.length === 1
      ? state.candidates[0]
      : answer;
    return state.guesses[r] ? evaluateGuess(state.guesses[r], target) : [];
  }

  function buildShareCard() {
    const scoreLabel = state.solved
      ? `${state.guesses.length || savedPrior?.guesses || "?"}/${MAX_GUESSES}`
      : (evilMode ? "DNF" : `X/${MAX_GUESSES}`);
    const rows = shareGrid();
    const prefix = evilMode ? "😈 Absurdle" : "🐞 Wordsmith";
    return [`${prefix} (${dateStr}) — ${scoreLabel}`, rows || cleanShareGrid(savedPrior?.share) || "Guess history unavailable"].join("\n");
  }

  function shareGrid() {
    return state.guesses.map((g, r) => {
      const marks = evalsForRow(r);
      return marks.map(m => (m === "correct" ? "🟩" : m === "present" ? "🟨" : "⬛")).join("");
    }).join("\n");
  }

  function render() {
    boardEl.innerHTML = "";
    const keyState = {};

    for (let r = 0; r < MAX_GUESSES; r++) {
      const rowDiv = document.createElement("div");
      rowDiv.className = "ws-row";
      const guessWord = state.guesses[r] || (r === state.guesses.length ? state.current : "");
      const evals = state.guesses[r] ? evalsForRow(r) : [];

      if (state.guesses[r]) {
        if (evilMode) {
          if (r === state.guesses.length - 1) {
            for (let c = 0; c < WORD_LEN; c++) {
              keyState[guessWord[c]] = evals[c];
            }
          }
        } else {
          for (let c = 0; c < WORD_LEN; c++) {
            const ch = guessWord[c];
            const ev = evals[c];
            const prev = keyState[ch];
            if (ev === "correct" || (ev === "present" && prev !== "correct") || (!prev && ev === "absent")) {
              keyState[ch] = ev;
            }
          }
        }
      }

      for (let c = 0; c < WORD_LEN; c++) {
        const tile = document.createElement("div");
        tile.className = "ws-tile";
        const ch = guessWord[c] || "";
        tile.textContent = ch;
        if (evals[c]) tile.classList.add(`ws-${evals[c]}`);
        else if (ch) tile.classList.add("ws-filled");
        if (evilMode && state.retconCell && state.retconCell.row === r && state.retconCell.col === c) {
          tile.classList.add("retcon-shimmer");
        }
        rowDiv.appendChild(tile);
      }
      boardEl.appendChild(rowDiv);
    }

    const nextKeyboardSignature = JSON.stringify(keyState);
    if (keyboardSignature !== nextKeyboardSignature) {
      keyboardSignature = nextKeyboardSignature;
      kbEl.innerHTML = "";
      KEY_ROWS.forEach(row => {
        const rowDiv = document.createElement("div");
        rowDiv.className = "ws-kb-row";
        row.forEach(k => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "ws-key" + (k.length > 1 ? " ws-key-wide" : "");
          btn.textContent = k;
          if (keyState[k]) btn.classList.add(`ws-${keyState[k]}`);
          btn.addEventListener("click", () => handleKey(k));
          rowDiv.appendChild(btn);
        });
        kbEl.appendChild(rowDiv);
      });
    }

    if (state.over) {
      shareBtn.classList.remove("hidden");
      const fallbackReveal = evilMode && Array.isArray(state.candidates) && state.candidates.length
        ? state.candidates[0]
        : answer;
      statusEl.textContent = state.solved
        ? `Solved in ${state.guesses.length || savedPrior?.guesses || "?"}/${MAX_GUESSES}!`
        : `${evilMode ? "DNF" : "Out of guesses"} — answer was ${fallbackReveal}.`;
    } else if (!dictionaryReady) {
      shareBtn.classList.add("hidden");
      statusEl.textContent = "Loading the full guess dictionary…";
    } else if (dictionaryFailed) {
      shareBtn.classList.add("hidden");
      statusEl.textContent = "Full dictionary unavailable; only today's curated words can be guessed.";
    } else {
      shareBtn.classList.add("hidden");
      const poolInfo = evilMode && Array.isArray(state.candidates) ? ` · ${state.candidates.length} candidates` : "";
      statusEl.textContent = `Guess ${Math.min(state.guesses.length + 1, MAX_GUESSES)} of ${MAX_GUESSES}${poolInfo}`;
    }
  }

  async function submitGuess() {
    if (state.over) return;
    if (state.current.length < WORD_LEN) {
      showToast("Need 5 letters");
      return;
    }
    if (!dictionaryReady) {
      showToast("The guess dictionary is still loading. Try again in a moment.");
      return;
    }
    const word = state.current.toUpperCase();
    if (validSet.size > 0 && !validSet.has(word)) {
      showToast("Not in word list");
      return;
    }

    if (evilMode) {
      const pool = Array.isArray(state.candidates) && state.candidates.length ? state.candidates : [...validSet];
      const bucket = bucketAbsurdleCandidates(word, pool);
      state.candidates = bucket.words;
      const turn = state.guesses.length;
      const isExactSingleWin = state.candidates.length === 1 && word === state.candidates[0];
      let displayed = [...bucket.pattern];
      if (!mercyMode && !isExactSingleWin) {
        const lied = computeAbsurdleLie(displayed, dateStr, state.sessionId, turn);
        displayed = lied.pattern;
        state.gaslit = true;
      }
      state.guesses.push(word);
      state.rowEvals.push(displayed);
      state.current = "";

      let pendingRetcon = false;
      if (!mercyMode && !state.retconApplied && (state.guesses.length === 4 || state.guesses.length === 5) && state.guesses.length > 1) {
        const targetRow = hashString(`${state.sessionId}|retcon|${state.guesses.length}`) % (state.guesses.length - 1);
        const targetCol = hashString(`${state.sessionId}|col|${state.guesses.length}`) % WORD_LEN;
        const states = ["absent", "present", "correct"];
        const rowArr = [...(state.rowEvals[targetRow] || Array(WORD_LEN).fill("absent"))];
        rowArr[targetCol] = states[(states.indexOf(rowArr[targetCol]) + 1) % states.length];
        state.rowEvals[targetRow] = rowArr;
        state.retconApplied = true;
        state.retconCell = { row: targetRow, col: targetCol };
        state.gaslit = true;
        pendingRetcon = true;
      }

      if (isExactSingleWin && !pendingRetcon) {
        state.solved = true;
        state.over = true;
        persistState();
        render();
        await recordGameResult("wordsmith", { solved: true, guesses: state.guesses.length, gaslit: state.gaslit, share: shareGrid() });
      } else if (state.guesses.length >= MAX_GUESSES) {
        state.solved = false;
        state.over = true;
        persistState();
        render();
        await recordGameResult("wordsmith", { solved: false, guesses: state.guesses.length, gaslit: state.gaslit, share: shareGrid() });
      } else {
        persistState();
        render();
      }
      return;
    }

    state.guesses.push(word);
    state.current = "";

    if (word === answer) {
      state.solved = true;
      state.over = true;
      persistState();
      render();
      await recordGameResult("wordsmith", { solved: true, guesses: state.guesses.length, share: shareGrid() });
    } else if (state.guesses.length >= MAX_GUESSES) {
      state.solved = false;
      state.over = true;
      persistState();
      render();
      await recordGameResult("wordsmith", { solved: false, guesses: state.guesses.length, share: shareGrid() });
    } else {
      persistState();
      render();
    }
  }

  function handleKey(key) {
    if (state.over) return;
    if (key === "ENTER") {
      submitGuess();
      return;
    }
    if (key === "⌫" || key === "BACKSPACE") {
      state.current = state.current.slice(0, -1);
      persistState();
      render();
      return;
    }
    if (/^[A-Z]$/.test(key) && state.current.length < WORD_LEN) {
      state.current += key;
      persistState();
      render();
    }
  }

  shareBtn.addEventListener("click", () => {
    shareResultText(buildShareCard());
  });

  const onKeyDown = (e) => {
    if (!container.isConnected) {
      window.removeEventListener("keydown", onKeyDown);
      return;
    }
    if (
      !container.closest(".game-view")?.classList.contains("active") ||
      document.body.classList.contains("maintenance-active") ||
      document.querySelector("dialog[open]") ||
      e.target?.closest?.("input, textarea, select, [contenteditable='true']")
    ) return;
    const button = e.target?.closest?.("button");
    if (button && (!container.contains(button) || e.key === "Enter" || e.key === " ")) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const k = e.key.toUpperCase();
    if (k === "ENTER") {
      e.preventDefault();
      handleKey("ENTER");
    } else if (k === "BACKSPACE") {
      e.preventDefault();
      handleKey("BACKSPACE");
    } else if (/^[A-Z]$/.test(k)) {
      handleKey(k);
    }
  };
  window.addEventListener("keydown", onKeyDown, { signal });

  render();
  const lastGuess = state.guesses.at(-1);
  if (!savedPrior && state.over && lastGuess &&
      ((state.solved && (evilMode || lastGuess === answer)) ||
       (!state.solved && state.guesses.length === MAX_GUESSES && (evilMode || lastGuess !== answer)))) {
    void recordGameResult("wordsmith", {
      solved: state.solved, guesses: state.guesses.length, ...(evilMode ? { gaslit: state.gaslit } : {}), share: shareGrid()
    });
  }
  loadWordsmithDictionary().then(words => {
    if (signal.aborted) return;
    words.forEach(word => validSet.add(word));
    if (evilMode && state.guesses.length === 0) {
      state.candidates = [...validSet];
    } else if (evilMode && (!Array.isArray(state.candidates) || state.candidates.length <= validSet.size)) {
      let pool = [...validSet];
      for (const g of state.guesses) {
        pool = bucketAbsurdleCandidates(g, pool).words;
      }
      if (!Array.isArray(state.candidates) || state.candidates.length === 0) {
        state.candidates = pool;
      }
    }
    dictionaryReady = true;
    render();
  }).catch(error => {
    if (signal.aborted) return;
    console.error("Could not load the full Wordsmith dictionary:", error);
    dictionaryFailed = true;
    dictionaryReady = true;
    showToast("The full Wordsmith dictionary could not be loaded.");
    render();
  });
}
