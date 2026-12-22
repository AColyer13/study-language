(function () {
  const THEME_KEY = "study-language-theme";
  const state = { corpus: null };

  const $ = (sel, root) => (root || document).querySelector(sel);

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function parseHash() {
    const raw = (location.hash || "#/").replace(/^#/, "") || "/";
    const parts = raw.split("/").filter(Boolean);
    if (!parts.length) return { name: "home" };
    if (parts[0] === "map") return { name: "map" };
    if (parts[0] === "languages") return { name: "languages" };
    if (parts[0] === "language" && parts[1]) return { name: "language", id: parts[1] };
    if (parts[0] === "readings") return { name: "readings" };
    if (parts[0] === "reading" && parts[1]) return { name: "reading", slug: parts[1] };
    if (parts[0] === "page" && parts[1]) return { name: "page", slug: parts[1] };
    if (parts[0] === "about") return { name: "about" };
    return { name: "missing" };
  }

  function pageBySlug(slug) {
    return state.corpus.pages.find((page) => page.slug === slug);
  }

  function setTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch (err) {
      /* private mode */
    }
    const btn = $("#theme-toggle");
    if (btn) btn.textContent = theme === "dark" ? "Light" : "Dark";
  }

  function renderNav(route) {
    const nav = $("#nav");
    const languages = state.corpus.languages
      .map((lang) => '<a class="sub" href="#/language/' + lang.id + '">' + escapeHtml(lang.name) + "</a>")
      .join("");
    nav.innerHTML =
      '<div class="nav-group"><div class="nav-label">Study</div>' +
      '<a href="#/" class="' + (route.name === "home" ? "active" : "") + '">Home</a>' +
      '<a href="#/map" class="' + (route.name === "map" ? "active" : "") + '">Map through time</a>' +
      '<a href="#/languages" class="' + (route.name === "languages" ? "active" : "") + '">Famous languages</a>' +
      '<a href="#/readings" class="' + (route.name === "readings" ? "active" : "") + '">Readings</a>' +
      '<a href="#/about" class="' + (route.name === "about" ? "active" : "") + '">About</a>' +
      "</div>" +
      '<div class="nav-group"><div class="nav-label">Languages</div>' +
      languages +
      "</div>";
  }

  function homeView() {
    const cards = state.corpus.languages
      .slice(0, 8)
      .map((lang) => {
        return (
          '<article class="card"><a class="cover" href="#/language/' +
          lang.id +
          '"><div class="kicker">' +
          escapeHtml(lang.family) +
          "</div><h2>" +
          escapeHtml(lang.name) +
          "</h2><p>" +
          escapeHtml(lang.why) +
          "</p></a></article>"
        );
      })
      .join("");
    return (
      '<section class="hero"><div class="kicker">Beside Latin and Greek</div>' +
      "<h1>Study Language</h1>" +
      '<p class="lede">Famous early languages, and a world map whose year you can change. Borders follow historical snapshots. Language colours are approximate, and the page says so.</p>' +
      '<p><a class="btn" href="#/map">Open the map</a> <a class="btn" href="#/languages">See the languages</a></p></section>' +
      '<section class="section"><h2>Start with the readings</h2><div class="grid">' +
      state.corpus.pages
        .filter((page) => page.type === "reading")
        .map((page) => '<article class="card"><a class="cover" href="#/reading/' + page.slug + '"><h2>' + escapeHtml(page.title) + "</h2></a></article>")
        .join("") +
      "</div></section>" +
      '<section class="section"><h2>Some of the languages</h2><div class="grid">' +
      cards +
      "</div></section>"
    );
  }

  function languagesView() {
    return (
      '<section class="hero"><h1>Famous early languages</h1><p class="lede">' +
      escapeHtml(state.corpus.languageNote) +
      "</p></section>" +
      '<div class="grid">' +
      state.corpus.languages
        .map((lang) => {
          return (
            '<article class="card"><a class="cover" href="#/language/' +
            lang.id +
            '"><div class="kicker">' +
            escapeHtml(lang.when) +
            "</div><h2>" +
            escapeHtml(lang.name) +
            "</h2><p>" +
            escapeHtml(lang.where) +
            "</p></a></article>"
          );
        })
        .join("") +
      "</div>"
    );
  }

  function languageView(id) {
    const page = pageBySlug(id);
    const lang = state.corpus.languages.find((item) => item.id === id);
    if (!page || !lang) return "<h1>Language not found</h1>";
    return (
      '<article class="prose"><div class="kicker">' +
      escapeHtml(lang.family) +
      "</div><h1>" +
      escapeHtml(lang.name) +
      "</h1>" +
      page.html +
      '<p><a href="#/map">See this language on the map</a></p></article>'
    );
  }

  function readingsView() {
    return (
      "<section class=\"hero\"><h1>Readings</h1><p class=\"lede\">Short pages on writing, spread, split, loss, and how to read the map.</p></section><div class=\"grid\">" +
      state.corpus.pages
        .filter((page) => page.type === "reading")
        .map((page) => '<article class="card"><a class="cover" href="#/reading/' + page.slug + '"><h2>' + escapeHtml(page.title) + "</h2><p>" + escapeHtml(page.text.slice(0, 160)) + "…</p></a></article>")
        .join("") +
      "</div>"
    );
  }

  function readingView(slug) {
    const page = pageBySlug(slug);
    if (!page) return "<h1>Reading not found</h1>";
    return '<article class="prose"><h1>' + escapeHtml(page.title) + "</h1>" + page.html + "</article>";
  }

  function aboutView() {
    return (
      '<article class="prose"><h1>About Study Language</h1>' +
      "<p>This is a zero-dependency static site. It introduces famous early languages beside Latin and Greek, and it offers a map of regions and languages through time.</p>" +
      "<p>The year control accepts any year from 10000 BCE to 2026 CE. Borders come from open historical snapshots. A year between snapshots shows the nearest snapshot. Language colours on historical maps are inferred from region names. Present-day country borders and a present-day language-family layer can be turned on for comparison.</p>" +
      "<p>No analytics, cookies, tracking, or third-party scripts or fonts are used. The only local storage is the light or dark theme, kept in this browser.</p>" +
      '<p>Intended address: https://acolyer13.github.io/study-language/</p>' +
      '<p><a href="#/reading/sources-and-licenses">Sources and licenses</a></p></article>'
    );
  }

  function render() {
    const route = parseHash();
    renderNav(route);
    const view = $("#view");
    document.body.classList.remove("nav-open");
    if (route.name === "home") view.innerHTML = homeView();
    else if (route.name === "map") {
      view.innerHTML = '<section class="hero"><h1>Map through time</h1><p class="lede">Change the year. The geography follows the nearest historical snapshot, or today’s countries after 2010.</p></section><div id="map-root"></div>';
      window.StudyLanguageMap.createMap($("#map-root"), state.corpus);
    } else if (route.name === "languages") view.innerHTML = languagesView();
    else if (route.name === "language") view.innerHTML = languageView(route.id);
    else if (route.name === "readings") view.innerHTML = readingsView();
    else if (route.name === "reading" || route.name === "page") view.innerHTML = readingView(route.slug);
    else if (route.name === "about") view.innerHTML = aboutView();
    else view.innerHTML = "<h1>Page not found</h1><p><a href=\"#/\">Return home</a></p>";
    $("#main") && $("#main").focus();
    view.setAttribute("tabindex", "-1");
    view.id = "view";
    if (route.name !== "map") view.focus();
  }

  function boot() {
    let theme = "light";
    try {
      theme = localStorage.getItem(THEME_KEY) || "light";
    } catch (err) {
      theme = "light";
    }
    setTheme(theme);
    $("#theme-toggle").addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      setTheme(next);
    });
    $("#menu-toggle").addEventListener("click", () => {
      document.body.classList.toggle("nav-open");
    });
    $("#skip-to-content").addEventListener("click", (event) => {
      event.preventDefault();
      const view = $("#view");
      if (view) view.focus();
    });
    window.addEventListener("hashchange", render);
    fetch("./data/corpus.json")
      .then((res) => res.json())
      .then((corpus) => {
        state.corpus = corpus;
        if (!location.hash) location.hash = "#/";
        render();
      })
      .catch(() => {
        $("#view").innerHTML = "<h1>Study Language</h1><p>The site data could not be loaded.</p>";
      });
  }

  boot();
})();
