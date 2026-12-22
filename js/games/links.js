import { recordGameResult, getSavedResults, showToast, shareResultText, saveGameState, reportGameStorageError } from "../app.js?v=20261222-34";
import { cleanShareGrid, linksGuessRow } from "../share-cards.js?v=20261222-34";

const MAX_MISTAKES = 4;

function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function initLinks(container, puzzle, dateStr, storageKey = `dc_links_${dateStr}`, options = {}) {
  const evilMode = Boolean(options?.evilMode);
  const mercyMode = Boolean(options?.mercyMode);
  const categories = Array.isArray(puzzle?.categories)
    ? puzzle.categories.filter(category =>
      category &&
      typeof category.title === "string" &&
      Array.isArray(category.words) &&
      category.words.length === 4 &&
      category.words.every(word => typeof word === "string")
    )
    : [];
  const allWords = categories.flatMap(c => c.words || []);
  const savedPrior = getSavedResults(dateStr)?.links;

  const defaultMimics = evilMode && allWords.length >= 8
    ? [allWords[1], allWords[5]].filter(Boolean)
    : [];

  let state = {
    order: shuffleArray(allWords),
    selected: [],
    solvedTitles: [],
    mistakes: 0,
    over: false,
    lost: false,
    shareRows: [],
    hintIndex: 0,
    activeHint: "",
    mimics: defaultMimics,
    mimicTargets: {},
    gaslit: false
  };

  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (raw && Array.isArray(raw.order)) {
      state = { ...state, ...raw };
    }
  } catch (error) {
    reportGameStorageError(error);
  }
  const validTitles = new Set(categories.map(category => category.title));
  state.order = Array.isArray(state.order) &&
    state.order.length === allWords.length &&
    new Set(state.order).size === allWords.length &&
    state.order.every(word => allWords.includes(word))
    ? state.order
    : shuffleArray(allWords);
  state.selected = Array.isArray(state.selected)
    ? state.selected.filter(word => allWords.includes(word)).slice(0, 4)
    : [];
  state.solvedTitles = Array.isArray(state.solvedTitles)
    ? [...new Set(state.solvedTitles.filter(title => validTitles.has(title)))]
    : [];
  state.mistakes = Number.isFinite(Number(state.mistakes))
    ? Math.max(0, Math.min(MAX_MISTAKES, Number(state.mistakes)))
    : 0;
  state.historyComplete = typeof state.historyComplete === "boolean"
    ? state.historyComplete
    : !(state.mistakes || state.solvedTitles.length) || Boolean(state.shareRows?.length);
  state.hintIndex = Number.isInteger(Number(state.hintIndex)) ? Math.max(0, Number(state.hintIndex)) : 0;
  state.activeHint = typeof state.activeHint === "string" ? state.activeHint : "";
  state.lost = Boolean(state.lost);
  state.shareRows = Array.isArray(state.shareRows)
    ? state.shareRows.filter(row => cleanShareGrid(row) && [...row].length === 4 && !row.includes("\n")).slice(0, 8)
    : [];
  state.over = Boolean(state.over) || state.lost || state.mistakes >= MAX_MISTAKES;
  if (!Array.isArray(state.mimics)) state.mimics = defaultMimics;
  if (!state.mimicTargets || typeof state.mimicTargets !== "object") state.mimicTargets = {};

  if (savedPrior?.solved) {
    state.solvedTitles = categories.map(c => c.title);
    state.mistakes = savedPrior.mistakes ?? state.mistakes;
    state.over = true;
    state.lost = false;
  } else if (savedPrior) {
    state.lost = true;
    state.over = true;
    if (state.solvedTitles.length === categories.length) state.solvedTitles = [];
  }

  const titleText = evilMode ? "Unlinked" : "Links";
  const introText = evilMode
    ? "Find four groups of four. Colors & titles stay redacted until all 4 are cleared."
    : "Find four groups of four related words.";

  container.innerHTML = `
    <div class="game-card links-card">
      <div class="game-toolbar">
        <div class="game-heading"><h2>${titleText}</h2><p class="game-intro">${introText}</p></div>
        <div class="toolbar-actions">
          <button type="button" id="links-hint-btn" class="btn-secondary">💡 Hint</button>
          <button type="button" id="links-shuffle-btn" class="btn-secondary">🔀 Shuffle</button>
          <button type="button" id="links-share-btn" class="btn-secondary hidden">Share result</button>
        </div>
      </div>
      <div id="links-hint-box" class="hint-banner ${state.activeHint ? "" : "hidden"}"></div>
      <div id="links-solved-rows" class="links-solved-rows"></div>
      <div id="links-grid" class="links-grid"></div>
      <div id="links-mistakes" class="links-mistakes"></div>
      <div class="links-actions">
        <button type="button" id="links-clear-btn" class="btn-secondary">Clear Selection</button>
        <button type="button" id="links-submit-btn" class="btn-primary">Submit Group</button>
      </div>
      <div id="links-status" class="game-status"></div>
    </div>
  `;

  const solvedRowsEl = container.querySelector("#links-solved-rows");
  const gridEl = container.querySelector("#links-grid");
  const mistakesEl = container.querySelector("#links-mistakes");
  const statusEl = container.querySelector("#links-status");
  const hintBtn = container.querySelector("#links-hint-btn");
  const hintBox = container.querySelector("#links-hint-box");
  const shuffleBtn = container.querySelector("#links-shuffle-btn");
  const clearBtn = container.querySelector("#links-clear-btn");
  const submitBtn = container.querySelector("#links-submit-btn");
  const shareBtn = container.querySelector("#links-share-btn");
  hintBox.textContent = state.activeHint;

  function persistState() {
    saveGameState(storageKey, {
      order: state.order,
      selected: state.selected,
      solvedTitles: state.solvedTitles,
      mistakes: state.mistakes,
      over: state.over,
      lost: state.lost,
      shareRows: state.shareRows,
      historyComplete: state.historyComplete,
      hintIndex: state.hintIndex,
      activeHint: state.activeHint,
      ...(evilMode ? {
        mimics: state.mimics,
        mimicTargets: state.mimicTargets,
        gaslit: state.gaslit
      } : {})
    });
  }

  function buildShareCard() {
    const livesLeft = Math.max(0, MAX_MISTAKES - state.mistakes);
    const prefix = evilMode ? "😈 Unlinked" : "🐞 Links";
    const statusText = state.lost
      ? (evilMode ? "SEVERED" : "not solved")
      : `${livesLeft} lives left`;
    const header = `${prefix} (${dateStr}) — ${state.solvedTitles.length}/4 groups (${statusText})`;
    const history = state.shareRows.join("\n") || cleanShareGrid(savedPrior?.share) || "Guess history unavailable";
    return [header, history, ...(!state.historyComplete && state.shareRows.length ? ["Earlier guesses unavailable"] : [])].join("\n");
  }

  function render() {
    const solvedSet = new Set(state.solvedTitles);
    const allCleared = state.solvedTitles.length === categories.length && !state.lost;
    solvedRowsEl.innerHTML = "";
    categories
      .filter(c => solvedSet.has(c.title))
      .forEach(c => {
        const banner = document.createElement("div");
        const suppress = evilMode && !allCleared;
        banner.className = `links-solved-banner ${suppress ? "lvl-1" : `lvl-${c.level || 1}`}`;
        const title = document.createElement("strong");
        const words = document.createElement("span");
        title.textContent = suppress ? "GROUP LOCKED · TITLE REDACTED" : c.title;
        words.textContent = (c.words || []).join(", ");
        banner.append(title, words);
        solvedRowsEl.appendChild(banner);
      });
    if (state.lost) {
      categories
        .filter(c => !solvedSet.has(c.title))
        .forEach(c => {
          const banner = document.createElement("div");
          banner.className = `links-solved-banner lvl-${c.level || 1}`;
          const title = document.createElement("strong");
          const words = document.createElement("span");
          title.textContent = c.title;
          words.textContent = (c.words || []).join(", ");
          banner.append(title, words);
          solvedRowsEl.appendChild(banner);
        });
    }

    const unsolvedWords = state.order.filter(w => {
      const owner = categories.find(c => (c.words || []).includes(w));
      return !owner || !solvedSet.has(owner.title);
    });

    gridEl.innerHTML = "";
    unsolvedWords.forEach(w => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "links-tile" + (state.selected.includes(w) ? " selected" : "");
      btn.textContent = w;
      btn.disabled = state.over;
      btn.addEventListener("click", () => {
        if (state.over) return;
        if (state.selected.includes(w)) {
          state.selected = state.selected.filter(x => x !== w);
        } else if (state.selected.length < 4) {
          state.selected.push(w);
        } else {
          showToast("Select up to 4 words");
        }
        persistState();
        render();
      });
      gridEl.appendChild(btn);
    });

    const remainingLives = Math.max(0, MAX_MISTAKES - state.mistakes);
    mistakesEl.textContent = `Mistakes remaining: ${"●".repeat(remainingLives)}${"○".repeat(state.mistakes)}`;

    if (state.over) {
      shareBtn.classList.remove("hidden");
      submitBtn.disabled = true;
      clearBtn.disabled = true;
      shuffleBtn.disabled = true;
      statusEl.textContent = allCleared
        ? "All 4 connections matched!"
        : (evilMode ? "SEVERED — groups revealed above." : "Out of mistakes — groups revealed above.");
    } else {
      shareBtn.classList.add("hidden");
      submitBtn.disabled = state.selected.length !== 4;
      clearBtn.disabled = false;
      shuffleBtn.disabled = false;
      statusEl.textContent = `Selected ${state.selected.length}/4`;
    }
  }

  async function handleSubmit() {
    if (state.over || state.selected.length !== 4) return;
    const selSet = new Set(state.selected);
    const row = linksGuessRow(state.selected, categories);
    if (row) state.shareRows.push(row);
    const matched = categories.find(
      c => !state.solvedTitles.includes(c.title) &&
        c.words.length === 4 &&
        c.words.every(w => selSet.has(w))
    );

    if (matched) {
      state.solvedTitles.push(matched.title);
      state.selected = [];
      const allCleared = state.solvedTitles.length === categories.length;
      showToast(evilMode && !allCleared ? "Group locked — title redacted." : `Matched: ${matched.title}`);
      if (allCleared) {
        state.over = true;
        persistState();
        render();
        await recordGameResult("links", {
          solved: true,
          mistakes: state.mistakes,
          ...(evilMode ? { gaslit: state.gaslit } : {}),
          share: state.historyComplete ? state.shareRows.join("\n") : ""
        });
        return;
      }
      persistState();
      render();
      return;
    }

    const oneAway = categories.some(
      c => !state.solvedTitles.includes(c.title) &&
        c.words.filter(w => selSet.has(w)).length === 3
    );

    if (evilMode) {
      const unsolvedCats = categories.filter(c => !state.solvedTitles.includes(c.title));
      for (const word of state.selected) {
        if (state.mimics.includes(word) && unsolvedCats.length > 1) {
          const nextCat = unsolvedCats.find(c => !c.words.includes(word) && c.title !== state.mimicTargets[word]) || unsolvedCats[0];
          state.mimicTargets[word] = nextCat.title;
          state.gaslit = true;
        }
      }
      if (oneAway && !mercyMode && Math.random() < 0.5) {
        const solvedSet = new Set(state.solvedTitles);
        const unsolvedIndices = state.order
          .map((w, idx) => ({ w, idx }))
          .filter(({ w }) => {
            const owner = categories.find(c => (c.words || []).includes(w));
            return !owner || !solvedSet.has(owner.title);
          });
        if (unsolvedIndices.length >= 2) {
          const a = unsolvedIndices[0].idx;
          const b = unsolvedIndices[unsolvedIndices.length - 1].idx;
          [state.order[a], state.order[b]] = [state.order[b], state.order[a]];
          state.gaslit = true;
          gridEl.classList.remove("evil-swap-shake");
          void gridEl.offsetWidth;
          gridEl.classList.add("evil-swap-shake");
        }
      }
    }

    state.mistakes += 1;
    state.selected = [];
    if (state.mistakes >= MAX_MISTAKES) {
      state.lost = true;
      state.over = true;
      showToast(evilMode ? "SEVERED" : "No mistakes left");
      persistState();
      render();
      await recordGameResult("links", {
        solved: false,
        mistakes: state.mistakes,
        ...(evilMode ? { gaslit: state.gaslit } : {}),
        share: state.historyComplete ? state.shareRows.join("\n") : ""
      });
    } else {
      showToast(oneAway ? "One away!" : "Not a match");
      persistState();
      render();
    }
  }

  hintBtn.addEventListener("click", () => {
    const unsolved = categories.filter(c => !state.solvedTitles.includes(c.title));
    const pool = unsolved.length ? unsolved : categories;
    if (!pool.length) return;
    const chosen = pool[state.hintIndex % pool.length];
    state.hintIndex += 1;
    state.activeHint = chosen.hint || "Look for a shared theme, phrase, or wordplay pattern.";
    hintBox.textContent = state.activeHint;
    hintBox.classList.remove("hidden");
    persistState();
  });

  shuffleBtn.addEventListener("click", () => {
    if (state.over) return;
    state.order = shuffleArray(state.order);
    persistState();
    render();
  });

  clearBtn.addEventListener("click", () => {
    state.selected = [];
    persistState();
    render();
  });

  submitBtn.addEventListener("click", handleSubmit);
  shareBtn.addEventListener("click", () => shareResultText(buildShareCard()));

  render();
  if (!savedPrior && categories.length === 4 && state.over &&
      ((state.lost && state.mistakes === MAX_MISTAKES) ||
       (!state.lost && state.solvedTitles.length === categories.length))) {
    void recordGameResult("links", {
      solved: !state.lost, mistakes: state.mistakes,
      share: state.historyComplete ? state.shareRows.join("\n") : ""
    });
  }
}
