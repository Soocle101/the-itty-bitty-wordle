import { showToast, recordGameResult } from "../app.js";

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLon/2)**2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function bearingArrow(lat1, lon1, lat2, lon2) {
  const y = Math.sin((lon2 - lon1) * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180);
  const x = Math.cos(lat1 * Math.PI / 180) * Math.sin(lat2 * Math.PI / 180) -
            Math.sin(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.cos((lon2 - lon1) * Math.PI / 180);
  const deg = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  const arrows = ["⬆️","↗️","➡️","↘️","⬇️","↙️","⬅️","↖️"];
  return arrows[Math.round(deg / 45) % 8];
}

function heatColor(km) {
  if (km === 0) return "#2e7d32";
  if (km < 1200) return "#c62828";
  if (km < 3000) return "#ef6c00";
  if (km < 6000) return "#f9a825";
  return "#fff59d";
}

export async function initAtlas(container, data, dateStr) {
  const target = data.target;
  const storageKey = `dc_atlas_${dateStr}`;
  let state = JSON.parse(localStorage.getItem(storageKey) || '{"guesses":[],"done":false}');

  container.innerHTML = `
    <div class="atlas-wrap">
      <svg id="atlas-map" viewBox="0 0 820 420"></svg>
      <div class="atlas-controls">
        <input list="country-list" id="atlas-input" placeholder="Guess a country..." />
        <datalist id="country-list">
          ${data.countries.map(c => `<option value="${c.name}">`).join("")}
        </datalist>
        <button id="atlas-btn" class="btn-primary">Guess</button>
      </div>
      <div class="atlas-guesses" id="atlas-guesses"></div>
    </div>
  `;

  const svg = d3.select(container.querySelector("#atlas-map"));
  const projection = d3.geoNaturalEarth1().scale(145).translate([410, 225]);
  const path = d3.geoPath().projection(projection);

  let worldFeatures = [];
  try {
    const topo = await fetch("https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json").then(r => r.json());
    worldFeatures = topojson.feature(topo, topo.objects.countries).features;
  } catch (e) { console.warn("Map load error", e); }

  function render() {
    const guessedByName = {};
    state.guesses.forEach(g => { guessedByName[g.name.toLowerCase()] = g; });

    svg.selectAll("path")
      .data(worldFeatures)
      .join("path")
      .attr("d", path)
      .attr("stroke", "#888")
      .attr("stroke-width", 0.5)
      .attr("fill", d => {
        const n = (d.properties?.name || "").toLowerCase();
        const match = guessedByName[n] || Object.values(guessedByName).find(g => n.includes(g.name.toLowerCase()));
        return match ? heatColor(match.km) : "#c8d6c3";
      });

    const listEl = container.querySelector("#atlas-guesses");
    listEl.innerHTML = "";
    [...state.guesses].reverse().forEach(g => {
      const row = document.createElement("div");
      row.className = "atlas-row";
      row.innerHTML = `<span>${g.name}</span><span>${g.km === 0 ? "🎉 TARGET!" : `${g.km.toLocaleString()} km ${g.arrow}`}</span>`;
      listEl.appendChild(row);
    });
  }

  async function submitGuess() {
    if (state.done) return;
    const input = container.querySelector("#atlas-input");
    const val = input.value.trim().toLowerCase();
    const match = data.countries.find(c => c.name.toLowerCase() === val || c.code.toLowerCase() === val);
    if (!match) return showToast("Country not recognized");
    if (state.guesses.some(g => g.code === match.code)) return showToast("Already guessed!");

    const km = match.code === target.code ? 0 : haversineKm(match.lat, match.lon, target.lat, target.lon);
    const arrow = km === 0 ? "🎯" : bearingArrow(match.lat, match.lon, target.lat, target.lon);
    state.guesses.push({ code: match.code, name: match.name, km, arrow });
    input.value = "";

    if (km === 0) {
      state.done = true;
      showToast(`Found ${target.name} in ${state.guesses.length} guesses!`);
      await recordGameResult("atlas", { solved: true, guesses: state.guesses.length });
    }
    localStorage.setItem(storageKey, JSON.stringify(state));
    render();
  }

  container.querySelector("#atlas-btn").onclick = submitGuess;
  container.querySelector("#atlas-input").onkeydown = (e) => { if (e.key === "Enter") submitGuess(); };

  render();
}
