(function (global) {
  const FAMILY_COLORS = {
    "Indo-European": "#c46b4a",
    "Afro-Asiatic": "#d4a017",
    "Sino-Tibetan": "#c44b6a",
    "Niger-Congo / Atlantic-Congo": "#3d8b6e",
    Austronesian: "#3d7ea6",
    Dravidian: "#7a5ea7",
    Turkic: "#c47a2c",
    Uralic: "#5b8f4a",
    Austroasiatic: "#b85c38",
    "Tai-Kadai": "#c46b8a",
    Japonic: "#d07a9a",
    Koreanic: "#8a6bb5",
    Mongolic: "#a67c52",
    Mayan: "#2f8f7a",
    "Uto-Aztecan": "#4f8f3d",
    "Oto-Manguean": "#6a9a3d",
    Quechuan: "#b08948",
    Aymaran: "#8a7040",
    "Eskimo-Aleut": "#6a8eae",
    "Na-Dene": "#4a7a8a",
    Algic: "#5a8a6a",
    Iroquoian: "#6a7a4a",
    Siouan: "#8a7a4a",
    Muskogean: "#7a6a3a",
    "Pama-Nyungan / Australian": "#b56b3a",
    "Papuan (areal)": "#6a8a4a",
    "Tupian / Arawakan / other American": "#4a8a5a",
    "Nilo-Saharan": "#8a6a3a",
    "Khoe-Kwadi / isolate": "#a08050",
    "Sumerian (isolate)": "#8a5a2a",
    "Elamite (isolate)": "#9a6a3a",
    "Hurro-Urartian": "#7a5a3a",
    "Isolate / unclassified": "#7a6a78",
    "Kartvelian": "#6a5a8a",
    "Northwest Caucasian": "#5a6a8a",
    "Northeast Caucasian": "#6a5a7a",
    "Paleosiberian / isolate": "#5a7a8a",
    "Indus / unknown": "#8a7a60",
    "Minoan / unknown": "#7a7080",
    "Indigenous / local languages": "#8a8478",
    "Uncertain / local languages": "#b0a898",
    "Other families and isolates": "#8a8070",
    "Quechuan / Andean": "#b08948",
    "Algic / Iroquoian / other": "#5a8a6a",
    "Mongolic / Tungusic": "#a67c52",
  };

  const cache = {};

  function colorFor(family) {
    return FAMILY_COLORS[family] || "#8a8070";
  }

  function formatYear(year) {
    if (year < 0) return Math.abs(year) + " BCE";
    if (year === 0) return "1 BCE";
    return year + " CE";
  }

  function parseYearInput(raw, era) {
    const text = String(raw || "").trim().toUpperCase().replace(/,/g, "");
    if (!text) return null;
    let value = text;
    let chosenEra = "CE";
    let eraNamed = false;
    if (/\bBCE\b|\bBC\b/.test(text)) {
      chosenEra = "BCE";
      eraNamed = true;
      value = text.replace(/\bBCE\b|\bBC\b/g, "").trim();
    } else if (/\bCE\b|\bAD\b/.test(text)) {
      chosenEra = "CE";
      eraNamed = true;
      value = text.replace(/\bCE\b|\bAD\b/g, "").trim();
    } else if (era === "BCE" || era === "CE") {
      chosenEra = era;
    }
    if (!/^-?\d+$/.test(value)) return null;
    let year = parseInt(value, 10);
    if (year === 0) return { error: "There is no year 0. Use 1 BCE or 1 CE." };
    if (year < 0) return { year: year };
    if (chosenEra === "BCE") year = -Math.abs(year);
    return { year: year };
  }

  function nearestSnapshot(year, snapshots) {
    let best = snapshots[0];
    let bestDist = Math.abs(year - best.year);
    snapshots.forEach((snap) => {
      const dist = Math.abs(year - snap.year);
      if (dist < bestDist || (dist === bestDist && snap.year < best.year)) {
        best = snap;
        bestDist = dist;
      }
    });
    return best;
  }

  function loadJson(url) {
    if (cache[url]) return Promise.resolve(cache[url]);
    return fetch(url).then((res) => {
      if (!res.ok) throw new Error("Could not load " + url);
      return res.json();
    }).then((data) => {
      cache[url] = data;
      return data;
    });
  }

  function project(lon, lat, width, height) {
    const x = ((lon + 180) / 360) * width;
    const y = ((90 - lat) / 180) * height;
    return [x, y];
  }

  function polygonsOf(geom) {
    if (!geom) return [];
    if (geom.type === "Polygon") return [geom.coordinates];
    if (geom.type === "MultiPolygon") return geom.coordinates;
    return [];
  }

  function drawFeature(ctx, feature, width, height, fill, stroke, lineWidth) {
    polygonsOf(feature.geometry).forEach((rings) => {
      ctx.beginPath();
      rings.forEach((ring) => {
        ring.forEach((pt, i) => {
          const xy = project(pt[0], pt[1], width, height);
          if (i === 0) ctx.moveTo(xy[0], xy[1]);
          else ctx.lineTo(xy[0], xy[1]);
        });
        ctx.closePath();
      });
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill("evenodd");
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineWidth || 0.6;
        ctx.stroke();
      }
    });
  }

  function pointInRing(x, y, ring, width, height) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const a = project(ring[i][0], ring[i][1], width, height);
      const b = project(ring[j][0], ring[j][1], width, height);
      const intersect = a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1] + 0.0) + a[0];
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function hitFeature(features, x, y, width, height) {
    for (let i = features.length - 1; i >= 0; i -= 1) {
      const polys = polygonsOf(features[i].geometry);
      for (let p = 0; p < polys.length; p += 1) {
        const rings = polys[p];
        if (!pointInRing(x, y, rings[0], width, height)) continue;
        let hole = false;
        for (let h = 1; h < rings.length; h += 1) {
          if (pointInRing(x, y, rings[h], width, height)) hole = true;
        }
        if (!hole) return features[i];
      }
    }
    return null;
  }

  function featureCentroid(feature, width, height) {
    const polys = polygonsOf(feature.geometry);
    let best = null;
    let bestLen = 0;
    polys.forEach((rings) => {
      if (rings[0] && rings[0].length > bestLen) {
        best = rings[0];
        bestLen = rings[0].length;
      }
    });
    if (!best) return null;
    let lon = 0;
    let lat = 0;
    const n = best.length - 1;
    for (let i = 0; i < n; i += 1) {
      lon += best[i][0];
      lat += best[i][1];
    }
    return project(lon / n, lat / n, width, height);
  }

  function createMap(root, corpus) {
    const state = {
      year: 1,
      era: "CE",
      showTodayBorders: true,
      showTodayFamilies: false,
      showOverlays: true,
      snapshot: null,
      historical: null,
      countries: null,
      families: null,
      selected: null,
      meta: null,
    };

    root.innerHTML =
      '<div class="map-panel">' +
      '<div class="banner" id="map-honesty">Historical borders and language ranges are uncertain, especially early on. If you pick a year between snapshots, the map shows the nearest available snapshot and names that year. It does not invent a new border.</div>' +
      '<form class="year-controls" id="year-form">' +
      '<label for="year-range">Year <span id="year-readout">1 CE</span></label>' +
      '<input id="year-range" type="range" min="-10000" max="2026" step="1" value="1" aria-valuemin="-10000" aria-valuemax="2026" aria-valuenow="1" aria-label="Year, from 10000 BCE to 2026 CE">' +
      '<label for="year-typed">Type a year</label>' +
      '<input id="year-typed" type="text" inputmode="numeric" value="1" aria-describedby="year-help">' +
      '<fieldset class="era-set"><legend>Era</legend>' +
      '<label><input type="radio" name="era" value="BCE"> BCE</label>' +
      '<label><input type="radio" name="era" value="CE" checked> CE</label>' +
      "</fieldset>" +
      '<button type="submit">Show year</button>' +
      '<p id="year-help" class="muted">Any year from 10000 BCE to 2026 CE. Type the era, as in 500 BCE or 2020 CE, or choose BCE or CE before a bare number.</p>' +
      "</form>" +
      '<div class="map-toggles">' +
      '<label><input id="toggle-today" type="checkbox" checked> Show today’s country borders</label>' +
      '<label><input id="toggle-families" type="checkbox"> Show today’s language families</label>' +
      '<label><input id="toggle-overlays" type="checkbox" checked> Show famous-language ranges for this year</label>' +
      "</div>" +
      '<p class="countline" id="map-status" role="status">Loading map data…</p>' +
      '<div class="map-stage">' +
      '<canvas id="world-map" width="1100" height="560" role="img" aria-label="World map of regions and languages for the selected year"></canvas>' +
      "</div>" +
      '<div class="legend" id="map-legend" aria-label="Language family legend"></div>' +
      '<aside class="map-note card" id="map-note" hidden></aside>' +
      '<section class="section"><h2>What this year shows</h2>' +
      '<p class="muted">This list is the text alternative to the map. It names the snapshot, the regions, and the famous languages whose ranges include the selected year.</p>' +
      '<div id="map-list"></div></section>' +
      "</div>";

    const canvas = root.querySelector("#world-map");
    const ctx = canvas.getContext("2d");
    function fitCanvas() {
      const stage = root.querySelector(".map-stage");
      const cssWidth = Math.max(280, Math.floor(stage.clientWidth || 320));
      canvas.style.width = cssWidth + "px";
      canvas.style.height = Math.round(cssWidth * 560 / 1100) + "px";
    }
    fitCanvas();
    window.addEventListener("resize", fitCanvas);
    const range = root.querySelector("#year-range");
    const typed = root.querySelector("#year-typed");
    const readout = root.querySelector("#year-readout");
    const status = root.querySelector("#map-status");
    const list = root.querySelector("#map-list");
    const note = root.querySelector("#map-note");
    const legend = root.querySelector("#map-legend");

    function currentFeatures() {
      if (state.showTodayFamilies && state.families) return state.families.features;
      if (state.year >= 2011 && state.countries) return state.countries.features;
      return state.historical ? state.historical.features : [];
    }

    function overlaysForYear() {
      if (!state.showOverlays) return [];
      return corpus.languages.filter((lang) => state.year >= lang.start && state.year <= lang.end);
    }

    function setYear(year, options) {
      const min = corpus.coverage.minYear;
      const max = corpus.coverage.maxYear;
      const asked = year;
      if (year < min) year = min;
      if (year > max) year = max;
      if (year === 0) year = state.year < 0 ? -1 : 1;
      state.clamped = asked !== year && asked !== 0;
      state.year = year;
      state.era = year < 0 ? "BCE" : "CE";
      range.value = String(year);
      range.setAttribute("aria-valuenow", String(year));
      typed.value = String(Math.abs(year));
      root.querySelectorAll('input[name="era"]').forEach((el) => {
        el.checked = el.value === state.era;
      });
      readout.textContent = formatYear(year);
      return refresh();
    }

    function refresh() {
      const useModern = state.year >= 2011;
      const snap = nearestSnapshot(state.year, state.meta.snapshots);
      state.snapshot = snap;
      const jobs = [
        loadJson("./data/maps/" + snap.file),
        loadJson("./data/maps/countries-today.json"),
        loadJson("./data/maps/families-today.json"),
      ];
      return Promise.all(jobs).then((parts) => {
        state.historical = parts[0];
        state.countries = parts[1];
        state.families = parts[2];
        draw();
        renderList(useModern, snap);
        renderLegend();
        let snapText = useModern
          ? "Year " + formatYear(state.year) + " uses today’s country outlines, because the historical snapshot series ends in 2010."
          : state.year === snap.year
            ? "Year " + formatYear(state.year) + " matches the " + formatYear(snap.year) + " snapshot."
            : "Year " + formatYear(state.year) + " is shown with the nearest snapshot, " + formatYear(snap.year) + ". Borders are not interpolated.";
        if (state.clamped) {
          snapText = "That year is outside 10000 BCE to 2026 CE, so the map shows " + formatYear(state.year) + ". " + snapText;
        }
        status.textContent = snapText;
      }).catch((err) => {
        status.textContent = "The map data could not be loaded. " + err.message;
      });
    }

    function draw() {
      const width = canvas.width;
      const height = canvas.height;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--map-sea") || "#d7e3ea";
      ctx.fillRect(0, 0, width, height);
      const features = currentFeatures();
      features.forEach((feature) => {
        const family = feature.properties.family || feature.properties.group;
        drawFeature(ctx, feature, width, height, colorFor(family), "rgba(40,30,20,0.45)", 0.5);
      });
      if (state.showTodayBorders && state.countries) {
        state.countries.features.forEach((feature) => {
          drawFeature(ctx, feature, width, height, null, "rgba(20,16,12,0.85)", 0.8);
        });
      }
      overlaysForYear().forEach((lang) => {
        if (!lang.overlay) return;
        ctx.beginPath();
        lang.overlay.forEach((pt, i) => {
          const xy = project(pt[0], pt[1], width, height);
          if (i === 0) ctx.moveTo(xy[0], xy[1]);
          else ctx.lineTo(xy[0], xy[1]);
        });
        ctx.closePath();
        ctx.strokeStyle = "#2b2218";
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      });
      features.forEach((feature) => {
        const name = feature.properties.name;
        if (!name || name === "Unnamed region") return;
        const c = featureCentroid(feature, width, height);
        if (!c) return;
        if (c[0] < 8 || c[0] > width - 8) return;
        const polys = polygonsOf(feature.geometry);
        let span = 0;
        polys.forEach((rings) => {
          const ring = rings[0] || [];
          let minX = 180;
          let maxX = -180;
          ring.forEach((pt) => {
            if (pt[0] < minX) minX = pt[0];
            if (pt[0] > maxX) maxX = pt[0];
          });
          span = Math.max(span, maxX - minX);
        });
        if (span < 14) return;
        ctx.fillStyle = "rgba(30,22,16,0.8)";
        ctx.font = "10px Palatino, Georgia, serif";
        ctx.fillText(name.length > 22 ? name.slice(0, 20) + "…" : name, c[0], c[1]);
      });
    }

    function renderLegend() {
      const families = {};
      currentFeatures().forEach((feature) => {
        const family = feature.properties.family || feature.properties.group || "Uncertain / local languages";
        families[family] = (families[family] || 0) + 1;
      });
      legend.innerHTML = Object.keys(families)
        .sort()
        .map((family) => {
          return (
            '<span class="legend-item"><span class="swatch" style="background:' +
            colorFor(family) +
            '"></span>' +
            family +
            " (" +
            families[family] +
            ")</span>"
          );
        })
        .join("");
    }

    function renderList(useModern, snap) {
      const features = currentFeatures()
        .slice()
        .sort((a, b) => String(a.properties.name).localeCompare(String(b.properties.name)));
      const langs = overlaysForYear();
      const rows = features
        .map((feature) => {
          const p = feature.properties;
          return (
            "<tr><td><button type=\"button\" class=\"linkish\" data-feature=\"" +
            p.id +
            "\">" +
            escapeHtml(p.name) +
            "</button></td><td>" +
            escapeHtml(p.language || "") +
            "</td><td>" +
            escapeHtml(p.family || p.group || "") +
            "</td></tr>"
          );
        })
        .join("");
      list.innerHTML =
        "<p><strong>Selected year:</strong> " +
        formatYear(state.year) +
        ". <strong>Geography shown:</strong> " +
        (useModern ? "today’s countries" : "snapshot " + formatYear(snap.year)) +
        ".</p>" +
        "<p><strong>Famous languages whose teaching range includes this year:</strong> " +
        (langs.length ? langs.map((lang) => '<a href="#/language/' + lang.id + '">' + escapeHtml(lang.name) + "</a>").join(", ") : "none in the overlay list") +
        ".</p>" +
        '<div class="table-wrap"><table class="data"><thead><tr><th>Region</th><th>Language label</th><th>Family</th></tr></thead><tbody>' +
        rows +
        "</tbody></table></div>";
    }

    function showNote(feature) {
      if (!feature) {
        note.hidden = true;
        return;
      }
      const p = feature.properties;
      const lang = corpus.languages.find((item) => {
        const blob = ((p.language || "") + " " + (p.name || "")).toLowerCase();
        return blob.indexOf(item.name.toLowerCase().split(" ")[0]) !== -1;
      });
      note.hidden = false;
      note.setAttribute("tabindex", "-1");
      note.innerHTML =
        "<h2>" +
        escapeHtml(p.name) +
        "</h2>" +
        "<p><strong>Language label:</strong> " +
        escapeHtml(p.language || "uncertain") +
        "</p>" +
        "<p><strong>Family:</strong> " +
        escapeHtml(p.family || p.group || "uncertain") +
        "</p>" +
        "<p>This label is approximate. Historical region names in the border file were matched to a language family for teaching. It is not a census of every language spoken there.</p>" +
        (lang
          ? '<p><a href="#/language/' + lang.id + '">Open the note on ' + escapeHtml(lang.name) + "</a></p>"
          : "<p>No single famous-language page is tied to this region. See the language list for nearby traditions.</p>") +
        "<p class=\"muted\">Sources: historical-basemaps for the outline; Natural Earth and Glottography for present-day layers. See <a href=\"#/reading/sources-and-licenses\">Sources and licenses</a>.</p>";
      note.scrollIntoView({ block: "nearest" });
      note.focus();
    }

    function escapeHtml(value) {
      return String(value == null ? "" : value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    range.addEventListener("input", () => {
      let next = parseInt(range.value, 10);
      if (next === 0) next = state.year <= 1 && state.year >= -1 ? (state.year < 0 ? 1 : -1) : next;
      if (next === 0) next = -1;
      setYear(next);
    });
    root.querySelector("#year-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const era = (root.querySelector('input[name="era"]:checked') || {}).value || "CE";
      const parsed = parseYearInput(typed.value, era);
      if (!parsed) {
        status.textContent = "Type a whole year, such as 500, 500 BCE, or 1200 CE.";
        return;
      }
      if (parsed.error) {
        status.textContent = parsed.error;
        return;
      }
      setYear(parsed.year);
    });
    root.querySelector("#toggle-today").addEventListener("change", (event) => {
      state.showTodayBorders = event.target.checked;
      draw();
    });
    root.querySelector("#toggle-families").addEventListener("change", (event) => {
      state.showTodayFamilies = event.target.checked;
      draw();
      renderLegend();
      renderList(state.year >= 2011, state.snapshot);
    });
    root.querySelector("#toggle-overlays").addEventListener("change", (event) => {
      state.showOverlays = event.target.checked;
      draw();
      renderList(state.year >= 2011, state.snapshot);
    });
    canvas.addEventListener("click", (event) => {
      const rect = canvas.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
      const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
      const feature = hitFeature(currentFeatures(), x, y, canvas.width, canvas.height);
      state.selected = feature;
      showNote(feature);
    });
    canvas.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        status.textContent = "Use the list under the map to open a region by keyboard. The year slider and typed year also work by keyboard.";
      }
    });
    canvas.tabIndex = 0;
    list.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-feature]");
      if (!btn) return;
      const feature = currentFeatures().find((item) => item.properties.id === btn.getAttribute("data-feature"));
      showNote(feature);
    });

    return loadJson("./data/maps/meta.json").then((meta) => {
      state.meta = meta;
      return setYear(1);
    });
  }

  global.StudyLanguageMap = {
    createMap: createMap,
    parseYearInput: parseYearInput,
    nearestSnapshot: nearestSnapshot,
    formatYear: formatYear,
  };
})(window);
