const worldMap = L.map("world-map", {
  center: [20, 0],
  zoom: 2,
  minZoom: 2,
  worldCopyJump: true,
});

L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(worldMap);

let detailMap = null;
let selectedRect = null;
let detailRect = null;
let hoverRect = null;
let activeRequestId = 0;
let regionRadiusDeg = 2;
let resourceItems = [];
let detailLayers = {};
let detailTargetCore = null;
let detailTargetPulseA = null;
let detailTargetPulseB = null;
let intelSlideTimer = null;
let intelSlideIndex = 0;
let intelHovering = false;
let intelAutoEnabled = true;
let intelLastInteractionTs = 0;
const INTEL_IDLE_RESUME_MS = 4500;

const detailPanel = document.getElementById("detail-panel");
const dataPanel = document.getElementById("data-panel");
const regionLabel = document.getElementById("region-label");
const cardsEl = document.getElementById("data-cards");
const regionSizeInput = document.getElementById("region-size");
const regionSizeValue = document.getElementById("region-size-value");
const resourceTabsEl = document.getElementById("resource-tabs");
const resourceNote = document.getElementById("resource-note");
const toggleDetailBtn = document.getElementById("toggle-detail");
const toggleDataBtn = document.getElementById("toggle-data");
const intelPrevBtn = document.getElementById("intel-prev");
const intelToggleBtn = document.getElementById("intel-toggle");
const intelNextBtn = document.getElementById("intel-next");
const intelStatusEl = document.getElementById("intel-status");
const popularTargets = [
  { name: "New York", lat: 40.7128, lon: -74.006, radius: 2.5 },
  { name: "London", lat: 51.5074, lon: -0.1278, radius: 2.2 },
  { name: "Paris", lat: 48.8566, lon: 2.3522, radius: 2.2 },
  { name: "Dubai", lat: 25.2048, lon: 55.2708, radius: 2.4 },
  { name: "Tokyo", lat: 35.6762, lon: 139.6503, radius: 2.6 },
  { name: "Singapore", lat: 1.3521, lon: 103.8198, radius: 2.1 },
  { name: "Sydney", lat: -33.8688, lon: 151.2093, radius: 2.4 },
  { name: "Rio de Janeiro", lat: -22.9068, lon: -43.1729, radius: 2.4 },
  { name: "Cape Town", lat: -33.9249, lon: 18.4241, radius: 2.3 },
  { name: "Cairo", lat: 30.0444, lon: 31.2357, radius: 2.3 },
];
let hasSelection = false;

function makeBbox(lat, lon, radiusDeg = 2) {
  return {
    minLat: Math.max(-85, lat - radiusDeg),
    maxLat: Math.min(85, lat + radiusDeg),
    minLon: Math.max(-180, lon - radiusDeg),
    maxLon: Math.min(180, lon + radiusDeg),
  };
}

function formatNum(n, digits = 3) {
  return Number.parseFloat(n).toFixed(digits);
}

function setLoadingCards() {
  cardsEl.innerHTML = `
    <article class="card"><h3>Weather</h3><p class="status">Loading...</p></article>
    <article class="card"><h3>Recent Earthquakes</h3><p class="status">Loading...</p></article>
    <article class="card"><h3>Active Natural Events</h3><p class="status">Loading...</p></article>
    <article class="card"><h3>Built Environment</h3><p class="status">Loading...</p></article>
    <article class="card"><h3>Historical Context</h3><p class="status">Loading...</p></article>
    <article class="card"><h3>Air Quality</h3><p class="status">Loading...</p></article>
    <article class="card"><h3>Terrain Profile</h3><p class="status">Loading...</p></article>
    <article class="card"><h3>Infrastructure Density</h3><p class="status">Loading...</p></article>
  `;
  startIntelSlideshow();
}

function updateIntelControls() {
  const hasCards = cardsEl.querySelectorAll(".card").length > 0;
  const enabled = hasSelection && hasCards;

  if (intelPrevBtn) intelPrevBtn.disabled = !enabled;
  if (intelNextBtn) intelNextBtn.disabled = !enabled;
  if (intelToggleBtn) {
    intelToggleBtn.disabled = !enabled;
    intelToggleBtn.textContent = "|";
  }

  if (!intelStatusEl) return;
  if (!enabled) {
    intelStatusEl.textContent = "Intel deck standby";
    return;
  }

  if (!intelAutoEnabled) {
    intelStatusEl.textContent = "Manual mode";
    return;
  }

  if (intelHovering) {
    intelStatusEl.textContent = "Auto paused on hover";
    return;
  }

  const idleFor = Date.now() - intelLastInteractionTs;
  if (idleFor < INTEL_IDLE_RESUME_MS) {
    const secs = Math.max(1, Math.ceil((INTEL_IDLE_RESUME_MS - idleFor) / 1000));
    intelStatusEl.textContent = `Auto resumes in ${secs}s`;
  } else {
    intelStatusEl.textContent = "Auto cycling";
  }
}

function markIntelInteraction() {
  intelLastInteractionTs = Date.now();
  updateIntelControls();
}

function applyIntelStackState() {
  const cards = [...cardsEl.querySelectorAll(".card")];
  if (!cards.length) return;

  cards.forEach((card, index) => {
    card.classList.remove("stack-current", "stack-next", "stack-next2", "stack-hidden");
    const delta = (index - intelSlideIndex + cards.length) % cards.length;
    if (delta === 0) {
      card.classList.add("stack-current");
    } else if (delta === 1) {
      card.classList.add("stack-next");
    } else if (delta === 2) {
      card.classList.add("stack-next2");
    } else {
      card.classList.add("stack-hidden");
    }
  });
  updateIntelControls();
}

function stepIntelSlide(step = 1) {
  const liveCards = cardsEl.querySelectorAll(".card").length;
  if (!liveCards) return;
  intelSlideIndex = (intelSlideIndex + step + liveCards) % liveCards;
  applyIntelStackState();
}

function startIntelSlideshow() {
  const cards = [...cardsEl.querySelectorAll(".card")];
  if (!cards.length) return;

  if (intelSlideTimer) {
    clearInterval(intelSlideTimer);
    intelSlideTimer = null;
  }

  intelSlideIndex = 0;
  markIntelInteraction();
  applyIntelStackState();

  if (cards.length === 1) return;

  intelSlideTimer = setInterval(() => {
    if (!intelAutoEnabled || intelHovering) {
      updateIntelControls();
      return;
    }
    if (Date.now() - intelLastInteractionTs < INTEL_IDLE_RESUME_MS) {
      updateIntelControls();
      return;
    }
    const liveCards = cardsEl.querySelectorAll(".card").length;
    if (!liveCards) return;
    stepIntelSlide(1);
  }, 2600);
}

function setHoverRect(latlng) {
  const bbox = makeBbox(latlng.lat, latlng.lng, regionRadiusDeg);
  const bounds = [
    [bbox.minLat, bbox.minLon],
    [bbox.maxLat, bbox.maxLon],
  ];

  if (!hoverRect) {
    hoverRect = L.rectangle(bounds, {
      color: "#25f08a",
      weight: 1,
      opacity: 0.9,
      fillOpacity: 0.05,
      dashArray: "8 5",
      className: "hover-rect",
      interactive: false,
    }).addTo(worldMap);
    return;
  }

  hoverRect.setBounds(bounds);
}

function buildResourceItems() {
  resourceItems = [
    { label: "In-App Satellite", layer: "satellite" },
    { label: "In-App Topographic", layer: "topographic" },
  ];

  resourceTabsEl.innerHTML = "";

  resourceItems.forEach((item, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `resource-tab ${index === 0 ? "active" : ""}`;
    button.textContent = item.label;
    button.addEventListener("click", () => activateResource(index));
    resourceTabsEl.appendChild(button);
  });

  activateResource(0);
}

function refreshOverlayToggleLabels() {
  if (!toggleDetailBtn || !toggleDataBtn) return;

  if (!hasSelection) {
    toggleDetailBtn.disabled = true;
    toggleDataBtn.disabled = true;
    toggleDetailBtn.textContent = "Region Panel";
    toggleDataBtn.textContent = "Intel Panel";
    return;
  }

  toggleDetailBtn.disabled = false;
  toggleDataBtn.disabled = false;
  toggleDetailBtn.textContent = detailPanel.classList.contains("collapsed") ? "Show Region" : "Hide Region";
  toggleDataBtn.textContent = dataPanel.classList.contains("collapsed") ? "Show Intel" : "Hide Intel";
}

function activateResource(index) {
  const active = resourceItems[index];
  if (!active) return;

  const tabs = resourceTabsEl.querySelectorAll(".resource-tab");
  tabs.forEach((tab, i) => tab.classList.toggle("active", i === index));

  setDetailBaseLayer(active.layer);
  resourceNote.textContent = `Viewing: ${active.label}.`;
}

async function reverseGeocode(lat, lon) {
  try {
    const response = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=8&addressdetails=1`
    );
    if (!response.ok) throw new Error("reverse geocode failed");
    const data = await response.json();
    return data.display_name || "Selected coordinates";
  } catch {
    return `Lat ${formatNum(lat)}, Lon ${formatNum(lon)}`;
  }
}

async function fetchWeather(lat, lon) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,wind_speed_10m,precipitation,weather_code&timezone=auto`;
  const response = await fetch(url);
  if (!response.ok) throw new Error("weather failed");
  return response.json();
}

async function fetchEarthquakes(bbox) {
  const end = new Date();
  const start = new Date(end);
  start.setDate(end.getDate() - 30);

  const params = new URLSearchParams({
    format: "geojson",
    starttime: start.toISOString().split("T")[0],
    endtime: end.toISOString().split("T")[0],
    minlatitude: String(bbox.minLat),
    maxlatitude: String(bbox.maxLat),
    minlongitude: String(bbox.minLon),
    maxlongitude: String(bbox.maxLon),
    orderby: "time",
    limit: "5",
  });

  const response = await fetch(`https://earthquake.usgs.gov/fdsnws/event/1/query?${params.toString()}`);
  if (!response.ok) throw new Error("earthquakes failed");
  return response.json();
}

async function fetchNaturalEvents(bbox) {
  const response = await fetch(
    `https://eonet.gsfc.nasa.gov/api/v3/events?status=open&bbox=${bbox.minLon},${bbox.minLat},${bbox.maxLon},${bbox.maxLat}&limit=5`
  );
  if (!response.ok) throw new Error("events failed");
  return response.json();
}

async function fetchAirQuality(lat, lon) {
  const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,ozone,us_aqi,european_aqi&timezone=auto`;
  const response = await fetch(url);
  if (!response.ok) throw new Error("air quality failed");
  return response.json();
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

async function fetchElevationAndSlope(lat, lon) {
  const delta = 0.01;
  const points = [
    [lat, lon],
    [lat + delta, lon],
    [lat - delta, lon],
    [lat, lon + delta],
    [lat, lon - delta],
  ];
  const locStr = points.map((p) => `${p[0]},${p[1]}`).join("|");
  const response = await fetch(`https://api.opentopodata.org/v1/srtm90m?locations=${encodeURIComponent(locStr)}`);
  if (!response.ok) throw new Error("elevation failed");

  const data = await response.json();
  const results = data.results || [];
  if (!results.length || results.some((r) => r.elevation == null)) {
    throw new Error("elevation missing");
  }

  const center = results[0];
  const neighbors = results.slice(1);
  const deltas = neighbors.map((n, i) => {
    const [nLat, nLon] = points[i + 1];
    const km = haversineKm(lat, lon, nLat, nLon);
    const elevDeltaM = Math.abs(n.elevation - center.elevation);
    return km > 0 ? elevDeltaM / (km * 1000) : 0;
  });

  const avgGradient = deltas.reduce((sum, v) => sum + v, 0) / deltas.length;
  const approxSlopeDeg = Math.atan(avgGradient) * (180 / Math.PI);

  return {
    elevationM: center.elevation,
    approxSlopeDeg,
  };
}

async function fetchOverpassStats(bbox) {
  const query = `[out:json][timeout:25];(nwr["building"](${bbox.minLat},${bbox.minLon},${bbox.maxLat},${bbox.maxLon});nwr["tourism"](${bbox.minLat},${bbox.minLon},${bbox.maxLat},${bbox.maxLon});nwr["historic"](${bbox.minLat},${bbox.minLon},${bbox.maxLat},${bbox.maxLon}););out tags 8000;`;

  const response = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: `data=${encodeURIComponent(query)}`,
  });

  if (!response.ok) throw new Error("overpass failed");
  const data = await response.json();
  const elements = data.elements || [];

  const byType = (key) => elements.filter((el) => Boolean(el.tags?.[key]));
  const buildings = byType("building");
  const tourism = byType("tourism");
  const historic = byType("historic");

  const topKinds = (items, key) => {
    const freq = new Map();
    items.forEach((item) => {
      const v = item.tags?.[key] || "unknown";
      freq.set(v, (freq.get(v) || 0) + 1);
    });
    return [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k, c]) => `${k} (${c})`);
  };

  return {
    scannedElements: elements.length,
    buildings: buildings.length,
    tourism: tourism.length,
    historic: historic.length,
    topTourism: topKinds(tourism, "tourism"),
    topHistoric: topKinds(historic, "historic"),
    truncated: elements.length >= 7900,
  };
}

async function fetchWikiInsights(lat, lon) {
  const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${lat}|${lon}&gsradius=10000&gslimit=5&format=json&origin=*`;
  const searchResponse = await fetch(searchUrl);
  if (!searchResponse.ok) throw new Error("wiki geosearch failed");

  const searchData = await searchResponse.json();
  const places = searchData.query?.geosearch || [];
  if (!places.length) {
    return { title: null, extract: null, places: [] };
  }

  const title = places[0].title;
  const summaryResponse = await fetch(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`
  );

  let extract = null;
  if (summaryResponse.ok) {
    const summaryData = await summaryResponse.json();
    extract = summaryData.extract || null;
  }

  return {
    title,
    extract,
    places: places.map((p) => ({
      title: p.title,
      distanceKm: formatNum(p.dist / 1000, 1),
    })),
  };
}

async function fetchInfrastructureStats(bbox) {
  const query = `[out:json][timeout:25];(nwr["amenity"="hospital"](${bbox.minLat},${bbox.minLon},${bbox.maxLat},${bbox.maxLon});nwr["amenity"="school"](${bbox.minLat},${bbox.minLon},${bbox.maxLat},${bbox.maxLon});way["highway"](${bbox.minLat},${bbox.minLon},${bbox.maxLat},${bbox.maxLon}););out geom 4000;`;
  const response = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: `data=${encodeURIComponent(query)}`,
  });

  if (!response.ok) throw new Error("infrastructure failed");
  const data = await response.json();
  const elements = data.elements || [];

  const hospitals = elements.filter((el) => el.tags?.amenity === "hospital").length;
  const schools = elements.filter((el) => el.tags?.amenity === "school").length;
  const roads = elements.filter((el) => el.type === "way" && Boolean(el.tags?.highway));

  let roadKm = 0;
  roads.forEach((way) => {
    if (!Array.isArray(way.geometry) || way.geometry.length < 2) return;
    for (let i = 1; i < way.geometry.length; i += 1) {
      const a = way.geometry[i - 1];
      const b = way.geometry[i];
      roadKm += haversineKm(a.lat, a.lon, b.lat, b.lon);
    }
  });

  return {
    hospitals,
    schools,
    roadCount: roads.length,
    roadKm,
    truncated: elements.length >= 3900,
  };
}

function renderWeatherCard(weather) {
  const current = weather.current;
  return `
    <article class="card">
      <h3>Weather (Open-Meteo)</h3>
      <p><strong>Temp:</strong> ${current.temperature_2m} ${weather.current_units.temperature_2m}</p>
      <p><strong>Wind:</strong> ${current.wind_speed_10m} ${weather.current_units.wind_speed_10m}</p>
      <p><strong>Precipitation:</strong> ${current.precipitation} ${weather.current_units.precipitation}</p>
      <p><strong>Weather code:</strong> ${current.weather_code}</p>
      <p class="status ok">Live open data loaded.</p>
    </article>
  `;
}

function renderEarthquakeCard(quakes) {
  const items = quakes.features || [];
  const list =
    items.length > 0
      ? `<ul>${items
          .map((f) => {
            const mag = f.properties.mag ?? "n/a";
            const place = f.properties.place ?? "Unknown";
            const t = new Date(f.properties.time).toLocaleString();
            return `<li>M ${mag} - ${place} (${t})</li>`;
          })
          .join("")}</ul>`
      : "<p>No earthquakes in the last 30 days for this region window.</p>";

  return `
    <article class="card">
      <h3>Recent Earthquakes (USGS)</h3>
      ${list}
      <p class="status ${items.length ? "ok" : "warn"}">${items.length ? "Events found" : "No events"}</p>
    </article>
  `;
}

function renderEventsCard(events) {
  const items = events.events || [];
  const list =
    items.length > 0
      ? `<ul>${items
          .map((e) => {
            const category = e.categories?.[0]?.title || "Uncategorized";
            return `<li>${e.title} (${category})</li>`;
          })
          .join("")}</ul>`
      : "<p>No active NASA EONET natural events for this region.</p>";

  return `
    <article class="card">
      <h3>Active Natural Events (NASA EONET)</h3>
      ${list}
      <p class="status ${items.length ? "ok" : "warn"}">${items.length ? "Open events found" : "No open events"}</p>
    </article>
  `;
}

function renderOverpassCard(stats) {
  const tourismKinds = stats.topTourism.length ? stats.topTourism.join(", ") : "None detected";
  const historicKinds = stats.topHistoric.length ? stats.topHistoric.join(", ") : "None detected";

  return `
    <article class="card">
      <h3>Built Environment (OpenStreetMap)</h3>
      <p><strong>Building footprints:</strong> ${stats.buildings}</p>
      <p><strong>Tourist places:</strong> ${stats.tourism}</p>
      <p><strong>Historic sites:</strong> ${stats.historic}</p>
      <p><strong>Top tourism types:</strong> ${tourismKinds}</p>
      <p><strong>Top historic types:</strong> ${historicKinds}</p>
      <p class="status ${stats.truncated ? "warn" : "ok"}">${stats.truncated ? "Sampled result window (truncated)" : "Complete sample window loaded"}</p>
    </article>
  `;
}

function renderHistoryCard(info) {
  if (!info.title) {
    return `
      <article class="card">
        <h3>Historical Context (Wikipedia)</h3>
        <p>No nearby reference article was found in the selected area.</p>
        <p class="status warn">No historical context found</p>
      </article>
    `;
  }

  const nearby = info.places
    .slice(0, 5)
    .map((place) => `<li>${place.title} (${place.distanceKm} km)</li>`)
    .join("");

  return `
    <article class="card">
      <h3>Historical Context (Wikipedia)</h3>
      <p><strong>Primary nearby reference:</strong> ${info.title}</p>
      <p>${info.extract || "Summary unavailable for this page."}</p>
      <p><strong>Nearby notable places:</strong></p>
      <ul>${nearby}</ul>
      <p class="status ok">Location context loaded</p>
    </article>
  `;
}

function renderAirQualityCard(aq) {
  const current = aq.current || {};
  return `
    <article class="card">
      <h3>Air Quality (Open-Meteo)</h3>
      <p><strong>US AQI:</strong> ${current.us_aqi ?? "n/a"}</p>
      <p><strong>EU AQI:</strong> ${current.european_aqi ?? "n/a"}</p>
      <p><strong>PM2.5:</strong> ${current.pm2_5 ?? "n/a"} ug/m3</p>
      <p><strong>PM10:</strong> ${current.pm10 ?? "n/a"} ug/m3</p>
      <p><strong>NO2 / O3:</strong> ${current.nitrogen_dioxide ?? "n/a"} / ${current.ozone ?? "n/a"} ug/m3</p>
      <p class="status ok">Air quality feed loaded</p>
    </article>
  `;
}

function renderTerrainCard(terrain) {
  return `
    <article class="card">
      <h3>Terrain Profile (OpenTopoData)</h3>
      <p><strong>Elevation:</strong> ${formatNum(terrain.elevationM, 0)} m</p>
      <p><strong>Approx slope:</strong> ${formatNum(terrain.approxSlopeDeg, 1)} deg</p>
      <p>Slope is estimated from nearby elevation points around the selected center.</p>
      <p class="status ok">Terrain model loaded</p>
    </article>
  `;
}

function renderInfraCard(infra) {
  return `
    <article class="card">
      <h3>Infrastructure Density (OpenStreetMap)</h3>
      <p><strong>Hospitals:</strong> ${infra.hospitals}</p>
      <p><strong>Schools:</strong> ${infra.schools}</p>
      <p><strong>Road segments:</strong> ${infra.roadCount}</p>
      <p><strong>Estimated road length:</strong> ${formatNum(infra.roadKm, 1)} km</p>
      <p class="status ${infra.truncated ? "warn" : "ok"}">${infra.truncated ? "Sampled road set (truncated)" : "Infrastructure sample loaded"}</p>
    </article>
  `;
}

function initDetailMap(lat, lon) {
  if (!detailMap) {
    detailMap = L.map("detail-map", {
      center: [lat, lon],
      zoom: 7,
    });

    detailLayers.satellite = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      {
        attribution:
          "Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and GIS User Community",
      }
    );

    detailLayers.topographic = L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
      maxZoom: 17,
      attribution:
        'Map data: &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, <a href="https://viewfinderpanoramas.org">SRTM</a> | Map style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a>',
    });

    detailLayers.satellite.addTo(detailMap);
    L.control.layers({
      Satellite: detailLayers.satellite,
      Topographic: detailLayers.topographic,
    }).addTo(detailMap);
  } else {
    detailMap.setView([lat, lon], 7);
  }
}

function setDetailBaseLayer(layerKey) {
  if (!detailMap || !detailLayers.satellite || !detailLayers.topographic) return;

  [detailLayers.satellite, detailLayers.topographic].forEach((layer) => {
    if (detailMap.hasLayer(layer)) {
      detailMap.removeLayer(layer);
    }
  });

  const target = detailLayers[layerKey] || detailLayers.satellite;
  target.addTo(detailMap);
}

async function selectRegion(lat, lng, radiusDeg) {
  const requestId = ++activeRequestId;
  const firstSelection = !hasSelection;
  hasSelection = true;
  const latText = formatNum(lat);
  const lonText = formatNum(lng);
  const bbox = makeBbox(lat, lng, radiusDeg);
  const statsBbox = makeBbox(lat, lng, Math.max(0.08, Math.min(0.3, radiusDeg / 4)));

  detailPanel.classList.remove("hidden");
  dataPanel.classList.remove("hidden");
  if (firstSelection) {
    detailPanel.classList.remove("collapsed");
    dataPanel.classList.remove("collapsed");
  }
  refreshOverlayToggleLabels();

  initDetailMap(lat, lng);
  detailMap.invalidateSize();

  if (selectedRect) {
    worldMap.removeLayer(selectedRect);
  }

  selectedRect = L.rectangle(
    [
      [bbox.minLat, bbox.minLon],
      [bbox.maxLat, bbox.maxLon],
    ],
    { color: "#25f08a", weight: 2, className: "selection-rect" }
  ).addTo(worldMap);

  if (detailMap) {
    if (detailRect) {
      detailMap.removeLayer(detailRect);
    }

    detailRect = L.rectangle(
      [
        [bbox.minLat, bbox.minLon],
        [bbox.maxLat, bbox.maxLon],
      ],
      { color: "#25f08a", weight: 2, className: "selection-rect" }
    ).addTo(detailMap);

    if (detailTargetCore) detailMap.removeLayer(detailTargetCore);
    if (detailTargetPulseA) detailMap.removeLayer(detailTargetPulseA);
    if (detailTargetPulseB) detailMap.removeLayer(detailTargetPulseB);

    detailTargetCore = L.circleMarker([lat, lng], {
      radius: 4,
      color: "#c8ffe2",
      weight: 2,
      fillColor: "#25f08a",
      fillOpacity: 0.75,
      className: "target-core",
    }).addTo(detailMap);

    detailTargetPulseA = L.circle([lat, lng], {
      radius: 12000,
      color: "#25f08a",
      weight: 1.2,
      fillOpacity: 0,
      className: "target-pulse",
    }).addTo(detailMap);

    detailTargetPulseB = L.circle([lat, lng], {
      radius: 12000,
      color: "#25f08a",
      weight: 1.2,
      fillOpacity: 0,
      className: "target-pulse delayed",
    }).addTo(detailMap);

    detailMap.fitBounds(detailRect.getBounds(), { padding: [20, 20] });
  }

  regionLabel.textContent = `Selected coordinates: ${latText}, ${lonText} (loading place name...)`;
  buildResourceItems();
  setLoadingCards();

  const placeName = await reverseGeocode(lat, lng);
  if (requestId !== activeRequestId) return;
  regionLabel.textContent = `${placeName} | Center: ${latText}, ${lonText} | Window: +/- ${radiusDeg} deg`;

  const settled = await Promise.allSettled([
    fetchWeather(lat, lng),
    fetchEarthquakes(bbox),
    fetchNaturalEvents(bbox),
    fetchOverpassStats(statsBbox),
    fetchWikiInsights(lat, lng),
    fetchAirQuality(lat, lng),
    fetchElevationAndSlope(lat, lng),
    fetchInfrastructureStats(statsBbox),
  ]);

  if (requestId !== activeRequestId) return;

  const weatherCard =
    settled[0].status === "fulfilled"
      ? renderWeatherCard(settled[0].value)
      : `<article class="card"><h3>Weather (Open-Meteo)</h3><p class="status warn">Unable to load weather for this region.</p></article>`;

  const earthquakeCard =
    settled[1].status === "fulfilled"
      ? renderEarthquakeCard(settled[1].value)
      : `<article class="card"><h3>Recent Earthquakes (USGS)</h3><p class="status warn">Unable to load earthquake feed for this region.</p></article>`;

  const eventCard =
    settled[2].status === "fulfilled"
      ? renderEventsCard(settled[2].value)
      : `<article class="card"><h3>Active Natural Events (NASA EONET)</h3><p class="status warn">Unable to load natural event feed for this region.</p></article>`;

  const overpassCard =
    settled[3].status === "fulfilled"
      ? renderOverpassCard(settled[3].value)
      : `<article class="card"><h3>Built Environment (OpenStreetMap)</h3><p class="status warn">Unable to load building/tourism/historic counts.</p></article>`;

  const historyCard =
    settled[4].status === "fulfilled"
      ? renderHistoryCard(settled[4].value)
      : `<article class="card"><h3>Historical Context (Wikipedia)</h3><p class="status warn">Unable to load nearby historical references.</p></article>`;

  const airQualityCard =
    settled[5].status === "fulfilled"
      ? renderAirQualityCard(settled[5].value)
      : `<article class="card"><h3>Air Quality (Open-Meteo)</h3><p class="status warn">Unable to load air quality feed.</p></article>`;

  const terrainCard =
    settled[6].status === "fulfilled"
      ? renderTerrainCard(settled[6].value)
      : `<article class="card"><h3>Terrain Profile (OpenTopoData)</h3><p class="status warn">Unable to load terrain profile.</p></article>`;

  const infraCard =
    settled[7].status === "fulfilled"
      ? renderInfraCard(settled[7].value)
      : `<article class="card"><h3>Infrastructure Density (OpenStreetMap)</h3><p class="status warn">Unable to load infrastructure statistics.</p></article>`;

  cardsEl.innerHTML = `${weatherCard}${earthquakeCard}${eventCard}${overpassCard}${historyCard}${airQualityCard}${terrainCard}${infraCard}`;
  startIntelSlideshow();
}

regionSizeInput.addEventListener("input", () => {
  regionRadiusDeg = Number.parseFloat(regionSizeInput.value);
  regionSizeValue.textContent = formatNum(regionRadiusDeg, 1);
});

worldMap.on("mousemove", (event) => {
  setHoverRect(event.latlng);
});

worldMap.on("mouseout", () => {
  if (hoverRect) {
    worldMap.removeLayer(hoverRect);
    hoverRect = null;
  }
});

worldMap.on("click", (event) => {
  selectRegion(event.latlng.lat, event.latlng.lng, regionRadiusDeg);
});

regionSizeValue.textContent = formatNum(regionRadiusDeg, 1);

function selectRandomPopularDefault() {
  if (!popularTargets.length) return;
  const randomTarget = popularTargets[Math.floor(Math.random() * popularTargets.length)];
  regionRadiusDeg = randomTarget.radius;
  regionSizeInput.value = String(regionRadiusDeg);
  regionSizeValue.textContent = formatNum(regionRadiusDeg, 1);

  const defaultBbox = makeBbox(randomTarget.lat, randomTarget.lon, regionRadiusDeg);
  worldMap.fitBounds(
    [
      [defaultBbox.minLat, defaultBbox.minLon],
      [defaultBbox.maxLat, defaultBbox.maxLon],
    ],
    { padding: [40, 40], maxZoom: 7 }
  );

  selectRegion(randomTarget.lat, randomTarget.lon, regionRadiusDeg);
}

setTimeout(selectRandomPopularDefault, 150);

if (toggleDetailBtn) {
  toggleDetailBtn.addEventListener("click", () => {
    if (!hasSelection || detailPanel.classList.contains("hidden")) return;
    detailPanel.classList.toggle("collapsed");
    if (!detailPanel.classList.contains("collapsed") && detailMap) {
      detailMap.invalidateSize();
    }
    refreshOverlayToggleLabels();
  });
}

if (toggleDataBtn) {
  toggleDataBtn.addEventListener("click", () => {
    if (!hasSelection || dataPanel.classList.contains("hidden")) return;
    dataPanel.classList.toggle("collapsed");
    refreshOverlayToggleLabels();
  });
}

refreshOverlayToggleLabels();
updateIntelControls();

if (cardsEl) {
  cardsEl.addEventListener("mouseenter", () => {
    intelHovering = true;
    markIntelInteraction();
  });
  cardsEl.addEventListener("mouseleave", () => {
    intelHovering = false;
    markIntelInteraction();
  });
}

if (intelPrevBtn) {
  intelPrevBtn.addEventListener("click", () => {
    if (!hasSelection) return;
    markIntelInteraction();
    stepIntelSlide(-1);
  });
}

if (intelNextBtn) {
  intelNextBtn.addEventListener("click", () => {
    if (!hasSelection) return;
    markIntelInteraction();
    stepIntelSlide(1);
  });
}

if (intelToggleBtn) {
  intelToggleBtn.addEventListener("click", () => {
    if (!hasSelection) return;
    intelAutoEnabled = !intelAutoEnabled;
    markIntelInteraction();
    updateIntelControls();
  });
}
