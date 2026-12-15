import { recordGameResult, getSavedResults, showToast, shareResultText } from "../app.js";

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.min(1,
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2);
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function compassBearing(lat1, lon1, lat2, lon2) {
  const toRad = d => (d * Math.PI) / 180;
  const toDeg = r => (r * 180) / Math.PI;
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
  const deg = (toDeg(Math.atan2(y, x)) + 360) % 360;
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return dirs[Math.round(deg / 45) % 8];
}

export function initAtlas(container, puzzle, dateStr) {
  const target = puzzle?.target || null;
  const countries = Array.isArray(puzzle?.countries) ? puzzle.countries : [];
  const hintText = target?.hint || "Use distance and bearing to narrow down the location.";
  const storageKey = `dc_atlas_${dateStr}`;
  const savedPrior = getSavedResults(dateStr)?.atlas;

  let state = {
    guesses: [], // { code, name, km, dir }
    solved: false,
    hintShown: false
  };

  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (raw && Array.isArray(raw.guesses)) {
      state = { ...state, ...raw };
    }
  } catch (_) {}
  const countryByCode = new Map(countries.map(country => [country.code, country]));
  state.guesses = Array.isArray(state.guesses)
    ? state.guesses.filter(guess =>
      guess &&
      countryByCode.has(guess.code) &&
      Number.isFinite(Number(guess.km)) &&
      typeof guess.dir === "string"
    ).map(guess => ({
      code: guess.code,
      name: countryByCode.get(guess.code).name,
      km: Math.max(0, Number(guess.km)),
      dir: guess.dir
    }))
    : [];
  state.solved = Boolean(state.solved);
  state.hintShown = Boolean(state.hintShown);

  if (savedPrior?.solved) {
    state.solved = true;
  }

  container.innerHTML = `
    <div class="game-card atlas-card">
      <div class="game-toolbar">
        <h2>Atlas</h2>
        <div class="toolbar-actions">
          <button type="button" id="atlas-hint-btn" class="btn-secondary">💡 Hint</button>
          <button type="button" id="atlas-share-btn" class="btn-secondary hidden">📤 Share</button>
        </div>
      </div>
      <div id="atlas-hint-box" class="hint-banner ${state.hintShown ? "" : "hidden"}"></div>
      <form id="atlas-form" class="atlas-form">
        <input
          type="text"
          id="atlas-input"
          list="atlas-datalist"
          placeholder="Type a country or island..."
          autocomplete="off"
          ${state.solved ? "disabled" : ""}
        />
        <datalist id="atlas-datalist">
        </datalist>
        <button type="submit" id="atlas-submit" class="btn-primary" ${state.solved ? "disabled" : ""}>Guess</button>
      </form>
      <div id="atlas-status" class="game-status"></div>
      <div id="atlas-list" class="atlas-list"></div>
    </div>
  `;

  const formEl = container.querySelector("#atlas-form");
  const inputEl = container.querySelector("#atlas-input");
  const submitBtn = container.querySelector("#atlas-submit");
  const statusEl = container.querySelector("#atlas-status");
  const listEl = container.querySelector("#atlas-list");
  const hintBtn = container.querySelector("#atlas-hint-btn");
  const hintBox = container.querySelector("#atlas-hint-box");
  const shareBtn = container.querySelector("#atlas-share-btn");
  hintBox.textContent = hintText;
  const datalist = container.querySelector("#atlas-datalist");
  countries.forEach(country => {
    const option = document.createElement("option");
    option.value = country.name;
    datalist.appendChild(option);
  });

  function persistState() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        guesses: state.guesses,
        solved: state.solved,
        hintShown: state.hintShown
      }));
    } catch (_) {}
  }

  function buildShareCard() {
    const count = state.guesses.length;
    return `🐞 Atlas (${dateStr}) — Solved in ${count} ${count === 1 ? "guess" : "guesses"} 🌍`;
  }

  function render() {
    listEl.innerHTML = "";
    [...state.guesses].reverse().forEach(g => {
      const row = document.createElement("div");
      row.className = "atlas-row" + (g.km === 0 ? " atlas-hit" : "");
      const name = document.createElement("span");
      const meta = document.createElement("span");
      name.className = "atlas-name";
      meta.className = "atlas-meta";
      name.textContent = g.name;
      meta.textContent = g.km === 0 ? "🎯 Target" : `${g.km.toLocaleString()} km · ${g.dir}`;
      row.append(name, meta);
      listEl.appendChild(row);
    });

    if (state.solved) {
      shareBtn.classList.remove("hidden");
      inputEl.disabled = true;
      submitBtn.disabled = true;
      statusEl.textContent = `Found ${target?.name || "target"} in ${state.guesses.length} ${state.guesses.length === 1 ? "guess" : "guesses"}!`;
    } else {
      shareBtn.classList.add("hidden");
      inputEl.disabled = false;
      submitBtn.disabled = false;
      statusEl.textContent = `Guesses so far: ${state.guesses.length}`;
    }
  }

  hintBtn.addEventListener("click", () => {
    state.hintShown = true;
    hintBox.textContent = hintText;
    hintBox.classList.remove("hidden");
    persistState();
  });

  shareBtn.addEventListener("click", () => {
    shareResultText(buildShareCard());
  });

  formEl.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.solved || !target) return;

    const query = inputEl.value.trim().toLowerCase();
    if (!query) return;

    const match = countries.find(
      c => c.name.toLowerCase() === query || c.code.toLowerCase() === query
    );
    if (!match) {
      showToast("Location not in Atlas list");
      return;
    }

    if (state.guesses.some(g => g.code === match.code)) {
      showToast("Already guessed");
      return;
    }

    const km = match.code === target.code
      ? 0
      : haversineKm(match.lat, match.lon, target.lat, target.lon);
    const dir = km === 0 ? "🎯" : compassBearing(match.lat, match.lon, target.lat, target.lon);

    state.guesses.push({ code: match.code, name: match.name, km, dir });
    inputEl.value = "";

    if (km === 0) {
      state.solved = true;
      persistState();
      render();
      await recordGameResult("atlas", { solved: true, guesses: state.guesses.length });
    } else {
      persistState();
      render();
    }
  });

  render();
}
