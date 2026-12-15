import { showToast, recordGameResult, shareResultText } from "../app.js";

const DICT_CACHE_KEY = "dc_valid_words_v1";
const DICT_URL = "https://gist.githubusercontent.com/dracos/dd0668f281e685bad51479e5acaadb93/raw/valid-wordle-words.txt";

let globalValidSet = null;
let dictLoadPromise = null;

async function ensureDictionary(seedWords) {
  if (globalValidSet) return globalValidSet;
  const base = new Set(seedWords.map(w => w.toUpperCase()));

  const cached = localStorage.getItem(DICT_CACHE_KEY);
  if (cached) {
    cached.split(",").forEach(w => { if (w.length === 5) base.add(w); });
    globalValidSet = base;
    return globalValidSet;
  }

  if (!dictLoadPromise) {
    dictLoadPromise = fetch(DICT_URL)
      .then(r => (r.ok ? r.text() : ""))
      .then(txt => {
        const words = txt
          .split(/\r?\n/)
          .map(w => w.trim().toUpperCase())
          .filter(w => /^[A-Z]{5}$/.test(w));
        if (words.length > 5000) {
          words.forEach(w => base.add(w));
          try { localStorage.setItem(DICT_CACHE_KEY, words.join(",")); } catch (_) {}
        }
        globalValidSet = base;
        return globalValidSet;
      })
      .catch(() => {
        globalValidSet = base;
        return globalValidSet;
      });
  }
  return dictLoadPromise;
}

async function isRealWord(word, validSet) {
  if (validSet.has(word)) return true;
  try {
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${word.toLowerCase()}`);
    if (res.ok) {
      validSet.add(word);
      return true;
    }
  } catch (_) {}
  return false;
}

export function initWordsmith(container, data, dateStr) {
  const answer = data.answer.toUpperCase();
  const seedWords = [...(data.validWords || []), answer];
  const validSet = new Set(seedWords.map(w => w.toUpperCase()));
  ensureDictionary(seedWords).then(fullSet => fullSet.forEach(w => validSet.add(w)));

  const storageKey = `dc_ws_${dateStr}`;
  let state = JSON.parse(localStorage.getItem(storageKey) || '{"guesses":[],"done":false}');
  if (!Array.isArray(state.guesses)) state.guesses = [];
  state.guesses = state.guesses.slice(0, 6).map(g => String(g).toUpperCase().slice(0, 5));
  if (state.guesses.includes(answer) || state.guesses.length >= 6) state.done = true;

  let current = "";
  let checking = false;
  let lastRevealedRow = -1;

  container.innerHTML = `
    <div class="ws-wrap">
      <div class="ws-board" id="ws-board"></div>
      <div class="ws-kb" id="ws-kb"></div>
      <div class="share-bar ${state.done ? "" : "hidden"}" id="ws-share-bar">
        <button id="ws-share-btn" class="btn-share">📤 Share Wordsmith</button>
      </div>
    </div>
  `;

  const board = container.querySelector("#ws-board");
  const kb = container.querySelector("#ws-kb");
  const shareBar = container.querySelector("#ws-share-bar");

  // Build 6x5 tiles once
  const tileMatrix = [];
  for (let r = 0; r < 6; r++) {
    const rowEl = document.createElement("div");
    rowEl.className = "ws-row";
    const rowTiles = [];
    for (let c = 0; c < 5; c++) {
      const tile = document.createElement("div");
      tile.className = "ws-tile";
      rowEl.appendChild(tile);
      rowTiles.push(tile);
    }
    board.appendChild(rowEl);
    tileMatrix.push(rowTiles);
  }

  // Build keyboard buttons once
  const keyButtons = new Map();
  ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"].forEach((letters, idx) => {
    const rEl = document.createElement("div");
    rEl.className = "kb-row";
    if (idx === 2) rEl.appendChild(makeKey("ENTER", "wide"));
    for (const ch of letters) {
      const btn = makeKey(ch);
      keyButtons.set(ch, btn);
      rEl.appendChild(btn);
    }
    if (idx === 2) rEl.appendChild(makeKey("⌫", "wide"));
    kb.appendChild(rEl);
  });

  function makeKey(label, extraClass = "") {
    const btn = document.createElement("button");
    btn.className = `kb-key ${extraClass}`;
    btn.textContent = label;
    btn.onclick = () => handleInput(label);
    return btn;
  }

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

  function buildShareText() {
    const cb = document.body.classList.contains("colorblind");
    const solved = state.guesses.includes(answer);
    const score = solved ? `${state.guesses.length}/6` : "X/6";
    const rows = state.guesses.map(g =>
      scoreGuess(g).map(c =>
        c === "correct" ? (cb ? "🟧" : "🟩") :
        c === "present" ? (cb ? "🟦" : "🟨") : "⬛"
      ).join("")
    ).join("\n");
    return `The Daily Chronicle — Wordsmith (${dateStr}) ${score}\n${rows}`;
  }

  container.querySelector("#ws-share-btn").onclick = () => shareResultText(buildShareText());

  function shakeCurrentRow() {
    const rowEl = board.children[state.guesses.length];
    if (!rowEl) return;
    rowEl.classList.remove("shake");
    void rowEl.offsetWidth;
    rowEl.classList.add("shake");
  }

  function render() {
    const keyColors = {};
    for (let r = 0; r < 6; r++) {
      const isCurrentRow = r === state.guesses.length && !state.done;
      const word = state.guesses[r] || (isCurrentRow ? current : "");
      const colors = state.guesses[r] ? scoreGuess(state.guesses[r]) : [];
      for (let c = 0; c < 5; c++) {
        const tile = tileMatrix[r][c];
        const ch = word[c] || "";
        if (tile.textContent !== ch) tile.textContent = ch;

        tile.className = "ws-tile";
        tile.style.animationDelay = "";
        if (ch && !colors[c]) tile.classList.add("filled");
        if (colors[c]) {
          tile.classList.add(colors[c]);
          if (r === lastRevealedRow) {
            tile.classList.add("reveal");
            tile.style.animationDelay = `${c * 65}ms`;
          }
          if (colors[c] === "correct" || (colors[c] === "present" && keyColors[ch] !== "correct") || !keyColors[ch]) {
            keyColors[ch] = colors[c];
          }
        }
      }
    }

    for (const [ch, btn] of keyButtons) {
      btn.className = `kb-key ${keyColors[ch] || ""}`;
    }

    if (state.done) shareBar.classList.remove("hidden");
  }

  async function handleInput(key) {
    if (state.done || checking || state.guesses.length >= 6) return;
    if (key === "⌫" || key === "BACKSPACE") {
      current = current.slice(0, -1);
      render();
    } else if (key === "ENTER") {
      if (current.length < 5) {
        shakeCurrentRow();
        return showToast("Not enough letters");
      }
      checking = true;
      await ensureDictionary(seedWords);
      globalValidSet.forEach(w => validSet.add(w));
      const valid = await isRealWord(current, validSet);
      checking = false;

      if (!valid) {
        shakeCurrentRow();
        return showToast("Not in word list");
      }
      lastRevealedRow = state.guesses.length;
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
      render();
    } else if (/^[A-Z]$/.test(key) && current.length < 5) {
      current += key;
      render();
    }
  }

  if (container._abortCtrl) container._abortCtrl.abort();
  container._abortCtrl = new AbortController();

  window.addEventListener("keydown", (e) => {
    if (!container.classList.contains("active") || e.ctrlKey || e.metaKey) return;
    if (document.activeElement && document.activeElement.tagName === "INPUT") return;
    const k = e.key.toUpperCase();
    if (k === "BACKSPACE" || k === "ENTER" || /^[A-Z]$/.test(k)) handleInput(k);
  }, { signal: container._abortCtrl.signal });

  render();
}
