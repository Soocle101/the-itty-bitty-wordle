import { showToast, recordGameResult, shareResultText } from "../app.js";

const COUNTRY_ALIASES = {
  "united states of america": ["united states", "usa", "us"],
  "united kingdom": ["uk", "great britain", "britain", "gbr"],
  "united arab emirates": ["uae", "are"],
  "south korea": ["korea", "republic of korea", "kor"],
  "north korea": ["dprk", "prk"],
  "russia": ["russian federation", "rus"],
  "czechia": ["czech republic", "cze"],
  "dem. rep. congo": ["democratic republic of the congo", "drc", "cod"],
  "central african rep.": ["central african republic", "car"],
  "s. sudan": ["south sudan"],
  "bosnia and herz.": ["bosnia", "bosnia and herzegovina"],
  "dominican rep.": ["dominican republic"],
  "eq. guinea": ["equatorial guinea"],
  "solomon is.": ["solomon islands"],
  "falkland is.": ["falkland islands"],
  "w. sahara": ["western sahara"]
};

let cachedGlobePromise = null;
function loadWorldFeatures() {
  if (!cachedGlobePromise) {
    cachedGlobePromise = fetch("https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json")
      .then(r => r.json())
      .then(topo => topojson.feature(topo, topo.objects.countries).features
        .filter(f => f.properties?.name && f.properties.name !== "Antarctica"));
  }
  return cachedGlobePromise;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function bearingArrow(lat1, lon1, lat2, lon2) {
  const y = Math.sin((lon2 - lon1) * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180);
  const x = Math.cos(lat1 * Math.PI / 180) * Math.sin(lat2 * Math.PI / 180) -
            Math.sin(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.cos((lon2 - lon1) * Math.PI / 180);
  const deg = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  const arrows = ["⬆️", "↗️", "➡️", "↘️", "⬇️", "↙️", "⬅️", "↖️"];
  return arrows[Math.round(deg / 45) % 8];
}

function heatColor(km) {
  const cb = document.body.classList.contains("colorblind");
  if (cb) {
    if (km === 0) return "#f5793a";
    if (km < 1200) return "#a95aa1";
    if (km < 3000) return "#38bdf8";
    if (km < 6000) return "#93c5fd";
    return "#e2e8f0";
  }
  if (km === 0) return "#16a34a";
  if (km < 1200) return "#dc2626";
  if (km < 3000) return "#ea580c";
  if (km < 6000) return "#eab308";
  return "#fde047";
}

function heatEmoji(km) {
  const cb = document.body.classList.contains("colorblind");
  if (km === 0) return cb ? "🟧" : "🟩";
  if (km < 1200) return cb ? "🟪" : "🟥";
  if (km < 3000) return cb ? "🟦" : "🟧";
  if (km < 6000) return "🟨";
  return "⬜";
}

function normalizeName(str) {
  return (str || "").toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();
}

export async function initAtlas(container, data, dateStr) {
  const storageKey = `dc_atlas_${dateStr}`;
  let state = JSON.parse(localStorage.getItem(storageKey) || '{"guesses":[],"done":false}');
  if (!Array.isArray(state.guesses)) state.guesses = [];
  if (state.guesses.some(g => g.km === 0)) state.done = true;

  container.innerHTML = `
    <div class="atlas-wrap">
      <div class="atlas-map-card">
        <svg id="atlas-map" viewBox="0 0 860 440"></svg>
        <div id="atlas-tooltip" class="atlas-tooltip hidden"></div>
        <div class="atlas-zoom-controls">
          <button id="atlas-zoom-in" type="button" title="Zoom in">+</button>
          <button id="atlas-zoom-out" type="button" title="Zoom out">−</button>
          <button id="atlas-zoom-reset" type="button" title="Reset view">Reset</button>
        </div>
        <div class="atlas-hint">Scroll or pinch to zoom • Drag to pan • Click any country to guess</div>
      </div>
      <div class="atlas-controls">
        <input list="country-list" id="atlas-input" placeholder="Search or click any country on the map..." autocomplete="off" ${state.done ? "disabled" : ""} />
        <datalist id="country-list"></datalist>
        <button id="atlas-btn" class="btn-primary" ${state.done ? "disabled" : ""}>Guess</button>
        <button id="atlas-share-btn" class="btn-share ${state.done ? "" : "hidden"}">📤 Share</button>
      </div>
      <div class="atlas-guesses" id="atlas-guesses"></div>
    </div>
  `;

  const svg = d3.select(container.querySelector("#atlas-map"));
  const mapG = svg.append("g").attr("class", "atlas-globe-layer");
  const tooltipEl = container.querySelector("#atlas-tooltip");
  const mapCard = container.querySelector(".atlas-map-card");
  const shareBtn = container.querySelector("#atlas-share-btn");
  const listEl = container.querySelector("#atlas-guesses");
  const projection = d3.geoNaturalEarth1().scale(152).translate([430, 235]);
  const path = d3.geoPath().projection(projection);

  const zoom = d3.zoom()
    .scaleExtent([1, 14])
    .on("zoom", (event) => {
      mapG.attr("transform", event.transform);
      mapG.selectAll("path").attr("stroke-width", 0.5 / event.transform.k);
    });

  svg.call(zoom);
  container.querySelector("#atlas-zoom-in").onclick = () => svg.transition().duration(250).call(zoom.scaleBy, 1.6);
  container.querySelector("#atlas-zoom-out").onclick = () => svg.transition().duration(250).call(zoom.scaleBy, 0.625);
  container.querySelector("#atlas-zoom-reset").onclick = () => svg.transition().duration(300).call(zoom.transform, d3.zoomIdentity);

  let worldFeatures = [];
  let allCountries = [];

  try {
    worldFeatures = await loadWorldFeatures();
    allCountries = worldFeatures.map((f, idx) => {
      const name = f.properties.name;
      const [lon, lat] = d3.geoCentroid(f);
      const id = String(f.id || idx);
      return { id, name, lat, lon };
    }).sort((a, b) => a.name.localeCompare(b.name));
  } catch (e) {
    console.warn("Map load error", e);
    allCountries = (data.countries || []).map(c => ({ id: c.code, name: c.name, lat: c.lat, lon: c.lon }));
  }

  container.querySelector("#country-list").innerHTML = allCountries.map(c => `<option value="${c.name}">`).join("");

  const rawTarget = data.target;
  const targetMatch = findCountryByQuery(rawTarget.name) || findCountryByQuery(rawTarget.code) || {
    id: rawTarget.code,
    name: rawTarget.name,
    lat: rawTarget.lat,
    lon: rawTarget.lon
  };

  function findCountryByQuery(q) {
    const norm = normalizeName(q);
    if (!norm) return null;

    let found = allCountries.find(c => normalizeName(c.name) === norm || normalizeName(c.id) === norm);
    if (found) return found;

    for (const [canonical, aliases] of Object.entries(COUNTRY_ALIASES)) {
      if (canonical === norm || aliases.includes(norm)) {
        found = allCountries.find(c => normalizeName(c.name) === normalizeName(canonical));
        if (found) return found;
      }
    }

    const legacy = (data.countries || []).find(
      c => normalizeName(c.code) === norm || normalizeName(c.name) === norm
    );
    if (legacy) {
      found = allCountries.find(c => normalizeName(c.name).includes(normalizeName(legacy.name)));
      if (found) return found;
    }

    const partial = allCountries.filter(c => normalizeName(c.name).startsWith(norm));
    if (partial.length === 1) return partial[0];
    return null;
  }

  function buildShareText() {
    const lines = state.guesses.map(g =>
      `${heatEmoji(g.km)} ${g.km === 0 ? "0 km 🎯" : `${g.km.toLocaleString()} km ${g.arrow}`}`
    ).join("\n");
    return `The Daily Chronicle — Atlas (${dateStr}) 🌍 ${state.guesses.length} guess${state.guesses.length === 1 ? "" : "es"}\n${lines}`;
  }

  shareBtn.onclick = () => shareResultText(buildShareText());

  function lookupGuess(d) {
    const idStr = String(d.id);
    const norm = normalizeName(d.properties?.name);
    return state.guesses.find(g => String(g.id) === idStr || normalizeName(g.name) === norm);
  }

  // Mount SVG paths ONCE
  const countryPaths = mapG.selectAll("path")
    .data(worldFeatures)
    .join("path")
    .attr("d", path)
    .attr("class", "atlas-country")
    .attr("stroke", "#475569")
    .attr("stroke-width", 0.5)
    .on("mouseenter", function (event, d) {
      const k = d3.zoomTransform(svg.node()).k;
      d3.select(this).raise().attr("stroke", "#0f172a").attr("stroke-width", 1.3 / k);
      const name = d.properties?.name || "";
      const g = lookupGuess(d);
      tooltipEl.textContent = g
        ? `${name} — ${g.km === 0 ? "Target!" : `${g.km.toLocaleString()} km ${g.arrow}`}`
        : `${name} (click to guess)`;
      tooltipEl.classList.remove("hidden");
    })
    .on("mousemove", (event) => {
      const rect = mapCard.getBoundingClientRect();
      const ttWidth = tooltipEl.offsetWidth || 160;
      const left = Math.max(8, Math.min(rect.width - ttWidth - 8, event.clientX - rect.left + 12));
      const top = Math.max(8, event.clientY - rect.top - 34);
      tooltipEl.style.left = `${left}px`;
      tooltipEl.style.top = `${top}px`;
    })
    .on("mouseleave", function () {
      const k = d3.zoomTransform(svg.node()).k;
      d3.select(this).attr("stroke", "#475569").attr("stroke-width", 0.5 / k);
      tooltipEl.classList.add("hidden");
    })
    .on("click", (event, d) => {
      if (event.defaultPrevented || state.done) return;
      const clicked = allCountries.find(c => String(c.id) === String(d.id)) || findCountryByQuery(d.properties?.name);
      if (clicked) submitCountry(clicked);
    });

  function render() {
    countryPaths.attr("fill", d => {
      const g = lookupGuess(d);
      return g ? heatColor(g.km) : "#cbd5e1";
    });

    listEl.innerHTML = "";
    const frag = document.createDocumentFragment();
    [...state.guesses].reverse().forEach(g => {
      const row = document.createElement("div");
      row.className = "atlas-row";
      row.innerHTML = `
        <span class="atlas-country-label">
          <span class="heat-dot" style="background:${heatColor(g.km)}"></span>
          ${g.name}
        </span>
        <span>${g.km === 0 ? "🎉 TARGET!" : `${g.km.toLocaleString()} km ${g.arrow}`}</span>
      `;
      frag.appendChild(row);
    });
    listEl.appendChild(frag);

    if (state.done) {
      shareBtn.classList.remove("hidden");
      container.querySelector("#atlas-input").disabled = true;
      container.querySelector("#atlas-btn").disabled = true;
    }
  }

  async function submitCountry(match) {
    if (state.done) return;
    if (state.guesses.some(g => String(g.id) === String(match.id) || normalizeName(g.name) === normalizeName(match.name))) {
      return showToast(`Already guessed ${match.name}!`);
    }

    const isTarget = String(match.id) === String(targetMatch.id) ||
                     normalizeName(match.name) === normalizeName(targetMatch.name);
    const km = isTarget ? 0 : haversineKm(match.lat, match.lon, targetMatch.lat, targetMatch.lon);
    const arrow = km === 0 ? "🎯" : bearingArrow(match.lat, match.lon, targetMatch.lat, targetMatch.lon);

    state.guesses.push({ id: match.id, name: match.name, km, arrow });
    container.querySelector("#atlas-input").value = "";

    if (km === 0) {
      state.done = true;
      showToast(`Found ${targetMatch.name} in ${state.guesses.length} guesses!`);
      await recordGameResult("atlas", { solved: true, guesses: state.guesses.length });
    }
    localStorage.setItem(storageKey, JSON.stringify(state));
    render();
  }

  function handleTextSubmit() {
    if (state.done) return;
    const input = container.querySelector("#atlas-input");
    const match = findCountryByQuery(input.value);
    if (!match) return showToast("Country not recognized");
    submitCountry(match);
  }

  container.querySelector("#atlas-btn").onclick = handleTextSubmit;
  container.querySelector("#atlas-input").onkeydown = (e) => { if (e.key === "Enter") handleTextSubmit(); };

  if (container._cbListener) window.removeEventListener("dc:colorblind-change", container._cbListener);
  container._cbListener = () => render();
  window.addEventListener("dc:colorblind-change", container._cbListener);

  render();
}
