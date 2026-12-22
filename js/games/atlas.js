import { recordGameResult, getSavedResults, showToast, shareResultText, saveGameState, reportGameStorageError } from "../app.js?v=20261222-34";
import { atlasGuessGrid, formatAtlasShareGrid } from "../share-cards.js?v=20261222-34";

const MIN_MAP_WIDTH = 15;
const MAX_MAP_WIDTH = 960;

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

const OPPOSITE_BEARING = {
  N: "S", NE: "SW", E: "W", SE: "NW",
  S: "N", SW: "NE", W: "E", NW: "SE"
};

export function invertBearing(dir) {
  return OPPOSITE_BEARING[dir] || dir;
}

export function initAtlas(container, puzzle, dateStr, storageKey = `dc_atlas_${dateStr}`, options = {}) {
  container._atlasAbortCtrl?.abort();
  container._atlasAbortCtrl = new AbortController();
  const { signal } = container._atlasAbortCtrl;
  const evilMode = Boolean(options?.evilMode);
  const mercyMode = Boolean(options?.mercyMode);
  const target = puzzle?.target || null;
  const countries = Array.isArray(puzzle?.countries) ? puzzle.countries : [];
  const hintText = target?.hint || "Use distance and bearing to narrow down the location.";
  const savedPrior = getSavedResults(dateStr)?.atlas;

  let state = {
    guesses: [], // { code, name, km, dir, inverted? }
    solved: false,
    hintShown: false,
    gaslit: false
  };

  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (raw && Array.isArray(raw.guesses)) {
      state = { ...state, ...raw };
    }
  } catch (error) { reportGameStorageError(error); }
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
      dir: guess.dir,
      inverted: Boolean(guess.inverted)
    }))
    : [];
  state.solved = Boolean(state.solved);
  state.hintShown = Boolean(state.hintShown);
  state.gaslit = Boolean(state.gaslit);

  if (savedPrior?.solved) {
    state.solved = true;
  }
  const guessedCodes = new Set(state.guesses.map(guess => guess.code));

  const titleText = evilMode ? "Unknown" : "Atlas";
  const introText = evilMode
    ? (mercyMode
      ? "Country borders hidden (Mercy Mode: bearings stay true)."
      : "Country borders hidden. Bearings under 1,500 km may invert every 3rd guess.")
    : "Find the location using distance and direction.";

  container.innerHTML = `
    <div class="game-card atlas-card">
      <div class="game-toolbar">
        <div class="game-heading"><h2>${titleText}</h2><p class="game-intro">${introText}</p></div>
        <div class="toolbar-actions">
          <button type="button" id="atlas-hint-btn" class="btn-secondary">💡 Hint</button>
          <button type="button" id="atlas-share-btn" class="btn-secondary hidden">Share result</button>
        </div>
      </div>
      <div id="atlas-hint-box" class="hint-banner ${state.hintShown ? "" : "hidden"}"></div>
      <div class="atlas-layout">
        <div class="atlas-map-card">
          <svg id="atlas-map" viewBox="0 0 960 548" role="img" aria-label="World map showing ${titleText} locations">
            <defs>
              <linearGradient id="atlas-ocean" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="${evilMode ? "#120d16" : "#b9e3f7"}" />
                <stop offset="100%" stop-color="${evilMode ? "#1e101c" : "#d8eff8"}" />
              </linearGradient>
            </defs>
            <rect class="atlas-ocean" width="960" height="548" rx="22" />
            <g class="atlas-graticule" id="atlas-graticule" aria-hidden="true"></g>
            <g class="atlas-boundaries" id="atlas-boundaries" aria-label="Country boundaries"></g>
            <g class="atlas-pins" id="atlas-pins" aria-label="Guess pins"></g>
          </svg>
          <div class="atlas-zoom-controls" role="group" aria-label="Map zoom controls">
            <button type="button" class="btn-glass" id="atlas-zoom-in" aria-label="Zoom in">+</button>
            <button type="button" class="btn-glass" id="atlas-zoom-out" aria-label="Zoom out">−</button>
            <button type="button" class="btn-glass" id="atlas-zoom-reset">Reset</button>
          </div>
          <div class="atlas-map-legend" aria-label="Map legend">
            <span>${evilMode ? "Borders redacted · Enter a country name to drop a pin" : "Click or tap a country to guess · Scroll or pinch to zoom"}</span>
            <span>Distances are approximate between reference points. Land neighbors are marked as bordering.</span>
            <span class="atlas-accessible-key">Map outlines: dashed = guessed · dotted = close · solid = target</span>
          </div>
        </div>
        <div class="atlas-play">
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
      </div>
    </div>
  `;

  const formEl = container.querySelector("#atlas-form");
  const inputEl = container.querySelector("#atlas-input");
  const submitBtn = container.querySelector("#atlas-submit");
  const statusEl = container.querySelector("#atlas-status");
  const listEl = container.querySelector("#atlas-list");
  const svgEl = container.querySelector("#atlas-map");
  const boundariesEl = container.querySelector("#atlas-boundaries");
  const pinsEl = container.querySelector("#atlas-pins");
  const graticuleEl = container.querySelector("#atlas-graticule");
  let boundaryFeatures = null;
  let borderIndex = null;
  let borderLoadFailed = false;
  const countryPaths = new Map();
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
    saveGameState(storageKey, {
      guesses: state.guesses,
      solved: state.solved,
      hintShown: state.hintShown,
      ...(evilMode ? { gaslit: state.gaslit } : {})
    });
  }

  function project(lon, lat) {
    const lambda = lon * Math.PI / 180;
    const phi = lat * Math.PI / 180;
    const phi2 = phi * phi;
    const phi4 = phi2 * phi2;
    const phi6 = phi4 * phi2;
    const x = lambda * (0.8707 - 0.131979 * phi2 + phi6 * (-0.013791 + phi2 * (0.003971 * phi2 - 0.001529 * phi4)));
    const y = phi * (1.007226 + phi2 * (0.015085 + phi4 * (-0.044475 + 0.028874 * phi2 - 0.005916 * phi4)));
    return [480 + x * 172, 274 - y * 172];
  }

  function getViewBox() {
    const { x, y, width, height } = svgEl.viewBox.baseVal;
    return { x, y, width, height };
  }

  function setViewBox({ x, y, width }) {
    const nextWidth = Math.max(MIN_MAP_WIDTH, Math.min(MAX_MAP_WIDTH, width));
    const nextHeight = nextWidth * (548 / 960);
    const nextX = Math.max(0, Math.min(960 - nextWidth, x));
    const nextY = Math.max(0, Math.min(548 - nextHeight, y));
    svgEl.setAttribute("viewBox", `${nextX} ${nextY} ${nextWidth} ${nextHeight}`);
  }

  function clientToMap(clientX, clientY) {
    const ctm = svgEl.getScreenCTM();
    if (!ctm) return { x: 480, y: 274 };
    const point = svgEl.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    return point.matrixTransform(ctm.inverse());
  }

  function zoomAt(factor, point) {
    const viewBox = getViewBox();
    const width = Math.max(MIN_MAP_WIDTH, Math.min(MAX_MAP_WIDTH, viewBox.width * factor));
    const ratio = width / viewBox.width;
    setViewBox({
      x: point.x - (point.x - viewBox.x) * ratio,
      y: point.y - (point.y - viewBox.y) * ratio,
      width
    });
  }

  function mapPointForButton() {
    const rect = svgEl.getBoundingClientRect();
    return clientToMap(rect.left + rect.width / 2, rect.top + rect.height / 2);
  }

  container.querySelector("#atlas-zoom-in").addEventListener("click", () => zoomAt(0.75, mapPointForButton()));
  container.querySelector("#atlas-zoom-out").addEventListener("click", () => zoomAt(1.33, mapPointForButton()));
  container.querySelector("#atlas-zoom-reset").addEventListener("click", () => setViewBox({ x: 0, y: 0, width: 960 }));

  const activePointers = new Map();
  let gesture = null;
  let suppressNextClick = false;

  function beginGesture() {
    const pointers = [...activePointers.values()];
    const viewBox = getViewBox();
    if (pointers.length >= 2) {
      const [first, second] = pointers;
      const midpoint = {
        x: (first.x + second.x) / 2,
        y: (first.y + second.y) / 2
      };
      gesture = {
        type: "pinch",
        distance: Math.hypot(first.x - second.x, first.y - second.y),
        anchor: clientToMap(midpoint.x, midpoint.y),
        viewBox
      };
    } else if (pointers.length === 1) {
      const [pointer] = pointers;
      gesture = {
        type: "pan",
        pointerId: pointer.id,
        x: pointer.x,
        y: pointer.y,
        viewBox,
        moved: false
      };
    } else {
      gesture = null;
    }
  }

  svgEl.addEventListener("pointerdown", event => {
    if (event.button !== 0 || event.target.closest(".atlas-zoom-controls")) return;
    activePointers.set(event.pointerId, { id: event.pointerId, x: event.clientX, y: event.clientY });
    beginGesture();
  });

  window.addEventListener("pointermove", event => {
    if (!activePointers.has(event.pointerId)) return;
    activePointers.set(event.pointerId, { id: event.pointerId, x: event.clientX, y: event.clientY });
    if (activePointers.size >= 2 && gesture?.type === "pinch") {
      const [first, second] = [...activePointers.values()];
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      if (gesture.distance > 0) {
        const width = Math.max(MIN_MAP_WIDTH, Math.min(MAX_MAP_WIDTH, gesture.viewBox.width * gesture.distance / distance));
        const ratio = width / gesture.viewBox.width;
        setViewBox({
          x: gesture.anchor.x - (gesture.anchor.x - gesture.viewBox.x) * ratio,
          y: gesture.anchor.y - (gesture.anchor.y - gesture.viewBox.y) * ratio,
          width
        });
      }
      event.preventDefault();
    } else if (gesture?.type === "pan" && gesture.pointerId === event.pointerId) {
      const dx = event.clientX - gesture.x;
      const dy = event.clientY - gesture.y;
      if (Math.hypot(dx, dy) > 3) gesture.moved = true;
      if (gesture.moved) {
        const rect = svgEl.getBoundingClientRect();
        setViewBox({
          x: gesture.viewBox.x - dx * gesture.viewBox.width / rect.width,
          y: gesture.viewBox.y - dy * gesture.viewBox.height / rect.height,
          width: gesture.viewBox.width
        });
        event.preventDefault();
      }
    }
  }, { passive: false, signal });

  function finishGesture(event) {
    if (!activePointers.has(event.pointerId)) return;
    if (gesture?.moved || gesture?.type === "pinch") suppressNextClick = true;
    activePointers.delete(event.pointerId);
    beginGesture();
  }

  window.addEventListener("pointerup", finishGesture, { signal });
  window.addEventListener("pointercancel", finishGesture, { signal });
  svgEl.addEventListener("click", event => {
    if (!suppressNextClick) return;
    suppressNextClick = false;
    event.preventDefault();
    event.stopPropagation();
  }, true);
  svgEl.addEventListener("wheel", event => {
    event.preventDefault();
    zoomAt(event.deltaY < 0 ? 0.85 : 1.18, clientToMap(event.clientX, event.clientY));
  }, { passive: false });

  function renderGraticule() {
    const paths = [];
    for (const lat of [-60, -30, 0, 30, 60]) {
      const points = [];
      for (let lon = -180; lon <= 180; lon += 4) points.push(project(lon, lat));
      paths.push(points);
    }
    for (const lon of [-120, -60, 0, 60, 120]) {
      const points = [];
      for (let lat = -80; lat <= 80; lat += 4) points.push(project(lon, lat));
      paths.push(points);
    }
    paths.forEach(points => {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(""));
      graticuleEl.appendChild(path);
    });
  }

  function renderPins() {
    if (!evilMode || !pinsEl) return;
    const frag = document.createDocumentFragment();
    for (const g of state.guesses) {
      const c = countryByCode.get(g.code);
      if (!c) continue;
      const [px, py] = project(c.lon, c.lat);
      const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      circle.setAttribute("cx", px.toFixed(1));
      circle.setAttribute("cy", py.toFixed(1));
      circle.setAttribute("r", g.code === target?.code ? "6" : "4");
      circle.setAttribute("fill", g.code === target?.code ? "#22c55e" : g.km < 1500 ? "#f97316" : "#ef4444");
      circle.setAttribute("stroke", "#ffffff");
      circle.setAttribute("stroke-width", "1.2");
      const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
      label.setAttribute("x", (px + 7).toFixed(1));
      label.setAttribute("y", (py + 3).toFixed(1));
      label.setAttribute("font-size", "9");
      label.setAttribute("fill", "#fecaca");
      label.textContent = g.name;
      frag.append(circle, label);
    }
    pinsEl.replaceChildren(frag);
  }

  function renderBoundaries() {
    if (evilMode) {
      boundariesEl.replaceChildren();
      renderPins();
      return;
    }
    if (!boundaryFeatures) return;
    const guessedByCode = new Map(state.guesses.map(guess => [guess.code, guess]));
    const fragment = document.createDocumentFragment();
    for (const feature of boundaryFeatures) {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      const guess = guessedByCode.get(feature.code);
      path.setAttribute("d", feature.path);
      path.setAttribute("data-country-code", feature.code);
      const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
      path.appendChild(title);
      countryPaths.set(feature.code, { path, title, name: feature.name });
      updateCountry(feature.code, guess);
      if (countryByCode.has(feature.code) && !state.solved && !guess) {
        path.setAttribute("tabindex", "0");
        path.setAttribute("role", "button");
        const makeGuess = () => {
          if (state.solved || guessedCodes.has(feature.code)) return;
          inputEl.value = countryByCode.get(feature.code).name;
          formEl.requestSubmit();
        };
        path.addEventListener("click", makeGuess);
        path.addEventListener("keydown", event => {
          if ((event.key === "Enter" || event.key === " ") && !state.solved && !guessedCodes.has(feature.code)) {
            event.preventDefault();
            makeGuess();
          }
        });
      }
      fragment.appendChild(path);
    }
    boundariesEl.replaceChildren(fragment);
  }

  function updateCountry(code, guess) {
    if (evilMode) {
      renderPins();
      return;
    }
    const country = countryPaths.get(code);
    if (!country) return;
    const { path, title, name } = country;
    const label = name + (guess ? ` · ${guessDescription(guess)}` : "");
    path.setAttribute("class", guess
      ? guess.code === target?.code ? "atlas-country atlas-country-target" : isBordering(guess.code) || guess.km < 1500 ? "atlas-country atlas-country-close" : "atlas-country atlas-country-guessed"
      : "atlas-country");
    path.setAttribute("aria-label", label);
    title.textContent = label;
    if (guess) {
      path.removeAttribute("tabindex");
      path.removeAttribute("role");
    }
  }

  async function loadBoundaries() {
    try {
      const response = await fetch("data/atlas/country-boundaries.json?v=20261222-34", { signal });
      if (!response.ok) throw new Error(`Map data request failed (${response.status}).`);
      const mapData = await response.json();
      if (signal.aborted) return;
      if (!Array.isArray(mapData.countries) || mapData.countries.some(country => !Array.isArray(country.neighbors))) {
        throw new Error("Atlas border data is incomplete.");
      }
      boundaryFeatures = mapData.countries;
      borderIndex = new Map(boundaryFeatures.map(country => [country.code, new Set(country.neighbors)]));
      renderBoundaries();
      render();
    } catch (error) {
      if (signal.aborted) return;
      console.error("Could not load Atlas country boundaries:", error);
      borderLoadFailed = true;
      boundariesEl.replaceChildren();
      showToast("Atlas map boundaries could not be loaded.");
      render();
    }
  }

  function buildShareCard() {
    const count = state.guesses.length || savedPrior?.guesses || 0;
    const grid = atlasGuessGrid(state.guesses, target?.code) || formatAtlasShareGrid(savedPrior?.share);
    const prefix = evilMode ? "😈 Unknown" : "🐞 Atlas";
    return [`${prefix} (${dateStr}) — ${count} ${count === 1 ? "guess" : "guesses"} 🌍`,
      grid || "Guess history unavailable",
      "🟥 <500 km · 🟧 <2,000 km · 🟨 <5,000 km · ⬜ farther · 🟩 found",
      "Distances use country reference points."].join("\n");
  }

  function isBordering(code) {
    return Boolean(borderIndex?.get(target?.code)?.has(code));
  }

  function guessDescription(guess) {
    if (guess.code === target?.code) return "🎯 Target";
    if (!borderIndex && !borderLoadFailed) return "Checking borders…";
    if (isBordering(guess.code)) return "Bordering country";
    const shownDir = guess.inverted ? `±${guess.dir}` : guess.dir;
    const direction = guess.km > 0 ? ` · ${shownDir}` : "";
    const unavailable = !borderIndex?.has(target?.code) || !borderIndex?.has(guess.code);
    return `≈${guess.km.toLocaleString()} km${direction} (reference points${unavailable ? "; border data unavailable" : ""})`;
  }

  function render() {
    if (evilMode) renderPins();
    listEl.innerHTML = "";
    const rank = guess => guess.code === target?.code ? 0 : isBordering(guess.code) ? 1 : 2;
    [...state.guesses].sort((a, b) => rank(a) - rank(b) || a.km - b.km || a.name.localeCompare(b.name)).forEach(g => {
      const row = document.createElement("div");
      row.className = "atlas-row" + (g.code === target?.code ? " atlas-hit" : "");
      const name = document.createElement("span");
      const meta = document.createElement("span");
      name.className = "atlas-name";
      meta.className = "atlas-meta" + (g.inverted ? " atlas-bearing-flicker" : "");
      name.textContent = g.name;
      meta.textContent = guessDescription(g);
      row.append(name, meta);
      listEl.appendChild(row);
    });

    if (state.solved) {
      shareBtn.classList.remove("hidden");
      inputEl.disabled = true;
      submitBtn.disabled = true;
      const count = state.guesses.length || savedPrior?.guesses || 0;
      statusEl.textContent = `Found ${target?.name || "target"} in ${count} ${count === 1 ? "guess" : "guesses"}!`;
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

    const query = inputEl.value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (!query) return;

    const match = countries.find(
      c => c.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase() === query
        || c.code.toLowerCase() === query
    );
    if (!match) {
      showToast("Country or location not found. Choose a suggestion from the list.");
      return;
    }

    if (state.guesses.some(g => g.code === match.code)) {
      showToast("Already guessed");
      return;
    }

    const correct = match.code === target.code;
    const km = correct
      ? 0
      : haversineKm(match.lat, match.lon, target.lat, target.lon);
    let dir = correct ? "🎯" : compassBearing(match.lat, match.lon, target.lat, target.lon);
    let inverted = false;
    if (evilMode && !mercyMode && !correct && km < 1500 && (state.guesses.length + 1) % 3 === 0) {
      dir = invertBearing(dir);
      inverted = true;
      state.gaslit = true;
    }

    const guess = { code: match.code, name: match.name, km, dir, inverted };
    state.guesses.push(guess);
    guessedCodes.add(match.code);
    inputEl.value = "";

    if (correct) {
      state.solved = true;
      for (const { path } of countryPaths.values()) {
        path.removeAttribute("tabindex");
        path.removeAttribute("role");
      }
    }
    updateCountry(match.code, guess);
    persistState();
    render();
    if (correct) {
      await recordGameResult("atlas", {
        solved: true,
        guesses: state.guesses.length,
        ...(evilMode ? { gaslit: state.gaslit } : {}),
        share: atlasGuessGrid(state.guesses, target?.code)
      });
    }
  });

  renderGraticule();
  render();
  if (!savedPrior && state.solved && target?.code && state.guesses.at(-1)?.code === target.code) {
    void recordGameResult("atlas", {
      solved: true,
      guesses: state.guesses.length,
      ...(evilMode ? { gaslit: state.gaslit } : {}),
      share: atlasGuessGrid(state.guesses, target.code)
    });
  }
  loadBoundaries();
}
