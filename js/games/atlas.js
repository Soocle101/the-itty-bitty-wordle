import { showToast, recordGameResult } from "../app.js";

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
  if (km === 0) return "#16a34a";
  if (km < 1200) return "#dc2626";
  if (km < 3000) return "#ea580c";
  if (km < 6000) return "#eab308";
  return "#fde047";
}

function normalizeName(str) {
  return (str || "").toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();
}

export async function initAtlas(container, data, dateStr) {
  const storageKey = `dc_atlas_${dateStr}`;
  let state = JSON.parse(localStorage.getItem(storageKey) || '{"guesses":[],"done":false}');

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
        <input list="country-list" id="atlas-input" placeholder="Search or click any country on the map..." autocomplete="off" />
        <datalist id="country-list"></datalist>
        <button id="atlas-btn" class="btn-primary">Guess</button>
      </div>
      <div class="atlas-guesses" id="atlas-guesses"></div>
    </div>
  `;

  const svg = d3.select(container.querySelector("#atlas-map"));
  const mapG = svg.append("g").attr("class", "atlas-globe-layer");
  const tooltipEl = container.querySelector("#atlas-tooltip");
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
    const topo = await fetch("https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json").then(r => r.json());
    worldFeatures = topojson.feature(topo, topo.objects.countries).features
      .filter(f => f.properties?.name && f.properties.name !== "Antarctica");

    allCountries = worldFeatures.map((f, idx) => {
      const name = f.properties.name;
      const [lon, lat] = d3.geoCentroid(f);
      const id = String(f.id || idx);
      return { id, name, lat, lon, feature: f };
    }).sort((a, b) => a.name.localeCompare(b.name));
  } catch (e) {
    console.warn("Map load error", e);
    allCountries = (data.countries || []).map(c => ({ id: c.code, name: c.name, lat: c.lat, lon: c.lon }));
  }

  // Populate autocomplete with all ~176 globe countries
  const datalist = container.querySelector("#country-list");
  datalist.innerHTML = allCountries.map(c => `<option value="${c.name}">`).join("");

  // Resolve today's target against the full globe list so coordinates & polygon match cleanly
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

    // 1. Direct name or ID match
    let found = allCountries.find(c => normalizeName(c.name) === norm || normalizeName(c.id) === norm);
    if (found) return found;

    // 2. Alias lookup
    for (const [canonical, aliases] of Object.entries(COUNTRY_ALIASES)) {
      if (canonical === norm || aliases.includes(norm)) {
        found = allCountries.find(c => normalizeName(c.name) === normalizeName(canonical));
        if (found) return found;
      }
    }

    // 3. Fallback to data.countries code -> name bridge
    const legacy = (data.countries || []).find(
      c => normalizeName(c.code) === norm || normalizeName(c.name) === norm
    );
    if (legacy) {
      found = allCountries.find(c => normalizeName(c.name).includes(normalizeName(legacy.name)));
      if (found) return found;
    }

    // 4. Partial prefix match if unambiguous
    const partial = allCountries.filter(c => normalizeName(c.name).startsWith(norm));
    if (partial.length === 1) return partial[0];

    return null;
  }

  function render() {
    const guessedById = {};
    const guessedByName = {};
    state.guesses.forEach(g => {
      if (g.id) guessedById[String(g.id)] = g;
      guessedByName[normalizeName(g.name)] = g;
    });

    mapG.selectAll("path")
      .data(worldFeatures)
      .join("path")
      .attr("d", path)
      .attr("class", "atlas-country")
      .attr("stroke", "#64748b")
      .attr("stroke-width", 0.5)
      .attr("fill", d => {
        const g = guessedById[String(d.id)] || guessedByName[normalizeName(d.properties?.name)];
        return g ? heatColor(g.km) : "#cbd5e1";
      })
      .on("mouseenter", function (event, d) {
        d3.select(this).raise().attr("stroke", "#0f172a").attr("stroke-width", 1.2);
        const name = d.properties?.name || "";
        const g = guessedById[String(d.id)] || guessedByName[normalizeName(name)];
        tooltipEl.textContent = g
          ? `${name} — ${g.km === 0 ? "Target!" : `${g.km.toLocaleString()} km ${g.arrow}`}`
          : `${name} (click to guess)`;
        tooltipEl.classList.remove("hidden");
      })
      .on("mousemove", (event) => {
        const rect = container.querySelector(".atlas-map-card").getBoundingClientRect();
        tooltipEl.style.left = `${event.clientX - rect.left + 12}px`;
        tooltipEl.style.top = `${event.clientY - rect.top - 28}px`;
      })
      .on("mouseleave", function () {
        const k = d3.zoomTransform(svg.node()).k;
        d3.select(this).attr("stroke", "#64748b").attr("stroke-width", 0.5 / k);
        tooltipEl.classList.add("hidden");
      })
      .on("click", (event, d) => {
        if (event.defaultPrevented) return; // Ignore clicks that were actually pan drags
        const clicked = allCountries.find(c => String(c.id) === String(d.id)) || findCountryByQuery(d.properties?.name);
        if (clicked) submitCountry(clicked);
      });

    const listEl = container.querySelector("#atlas-guesses");
    listEl.innerHTML = "";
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
      listEl.appendChild(row);
    });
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
    const input = container.querySelector("#atlas-input");
    const match = findCountryByQuery(input.value);
    if (!match) return showToast("Country not recognized");
    submitCountry(match);
  }

  container.querySelector("#atlas-btn").onclick = handleTextSubmit;
  container.querySelector("#atlas-input").onkeydown = (e) => { if (e.key === "Enter") handleTextSubmit(); };

  render();
}
