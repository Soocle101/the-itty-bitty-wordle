import { recordGameResult, getSavedResults, showToast, shareResultText, shareMyScorecard, saveGameState, reportGameStorageError } from "../app.js?v=20261215-19";
import { cleanShareGrid } from "../share-cards.js?v=20261215-19";
import { loadWordsmithDictionary } from "../wordsmith-dictionary.js?v=20261215-19";

const MAX_GUESSES = 6;
const WORD_LEN = 5;
const KEY_ROWS = [
  ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
  ["ENTER", "Z", "X", "C", "V", "B", "N", "M", "⌫"]
];

function evaluateGuess(guess, answer) {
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

export function initWordsmith(container, puzzle, dateStr, storageKey = `dc_ws_${dateStr}`) {
  container._wordsmithAbortCtrl?.abort();
  container._wordsmithAbortCtrl = new AbortController();
  const { signal } = container._wordsmithAbortCtrl;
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
    over: false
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

  if (savedPrior) {
    state.solved = Boolean(savedPrior.solved);
    state.over = true;
  }

  container.innerHTML = `
    <div class="game-card wordsmith-card">
      <div class="game-toolbar">
        <div class="game-heading"><h2>Wordsmith</h2><p class="game-intro">Guess the five-letter word in six tries.</p><p class="game-intro colorblind-key">★ Correct position · ◆ In the word, wrong position</p></div>
        <div class="toolbar-actions">
          <button type="button" id="ws-share-btn" class="btn-secondary hidden">📤 Share</button>
          <button type="button" id="ws-share-scores-btn" class="btn-secondary hidden">📤 Share My Scores</button>
        </div>
      </div>
      <div id="ws-board" class="ws-board" aria-label="Wordsmith grid"></div>
      <div id="ws-status" class="game-status"></div>
      <div id="ws-keyboard" class="ws-keyboard"></div>
    </div>
  `;

  const boardEl = container.querySelector("#ws-board");
  const statusEl = container.querySelector("#ws-status");
  const kbEl = container.querySelector("#ws-keyboard");
  const shareBtn = container.querySelector("#ws-share-btn");
  const shareScoresBtn = container.querySelector("#ws-share-scores-btn");
  let keyboardSignature = null;

  function persistState() {
    saveGameState(storageKey, {
      guesses: state.guesses,
      current: state.current,
      solved: state.solved,
      over: state.over
    });
  }

  function buildShareCard() {
    const scoreLabel = state.solved ? `${state.guesses.length || savedPrior?.guesses || "?"}/${MAX_GUESSES}` : `X/${MAX_GUESSES}`;
    const rows = shareGrid();
    return [`🐞 Wordsmith (${dateStr}) — ${scoreLabel}`, rows || cleanShareGrid(savedPrior?.share) || "Guess history unavailable"].join("\n");
  }

  function shareGrid() {
    return state.guesses.map(g => {
      const marks = evaluateGuess(g, answer);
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
      const evals = state.guesses[r] ? evaluateGuess(state.guesses[r], answer) : [];

      if (state.guesses[r]) {
        for (let c = 0; c < WORD_LEN; c++) {
          const ch = guessWord[c];
          const ev = evals[c];
          const prev = keyState[ch];
          if (ev === "correct" || (ev === "present" && prev !== "correct") || (!prev && ev === "absent")) {
            keyState[ch] = ev;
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
      shareScoresBtn.classList.remove("hidden");
      statusEl.textContent = state.solved
        ? `Solved in ${state.guesses.length || savedPrior?.guesses || "?"}/${MAX_GUESSES}!`
        : `Out of guesses — answer was ${answer}.`;
    } else if (!dictionaryReady) {
      shareBtn.classList.add("hidden");
      shareScoresBtn.classList.add("hidden");
      statusEl.textContent = "Loading the full guess dictionary…";
    } else if (dictionaryFailed) {
      shareBtn.classList.add("hidden");
      shareScoresBtn.classList.add("hidden");
      statusEl.textContent = "Full dictionary unavailable; only today's curated words can be guessed.";
    } else {
      shareBtn.classList.add("hidden");
      shareScoresBtn.classList.add("hidden");
      statusEl.textContent = `Guess ${Math.min(state.guesses.length + 1, MAX_GUESSES)} of ${MAX_GUESSES}`;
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
  shareScoresBtn.addEventListener("click", shareMyScorecard);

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
      ((state.solved && lastGuess === answer) ||
       (!state.solved && state.guesses.length === MAX_GUESSES && lastGuess !== answer))) {
    void recordGameResult("wordsmith", {
      solved: state.solved, guesses: state.guesses.length, share: shareGrid()
    });
  }
  loadWordsmithDictionary().then(words => {
    if (signal.aborted) return;
    words.forEach(word => validSet.add(word));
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
