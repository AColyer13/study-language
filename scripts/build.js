#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const RESEARCH = path.join(ROOT, "research");
const SITE_SRC = path.join(ROOT, "site");
const DATA = path.join(ROOT, "data");
const OUT = path.join(ROOT, "_site");

function fail(message) {
  console.error("build failed: " + message);
  process.exit(1);
}

function readUtf8(filePath) {
  return fs.readFileSync(filePath, "utf8");
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function rmDir(dir) {
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
}

function copyDir(from, to) {
  ensureDir(to);
  fs.readdirSync(from, { withFileTypes: true }).forEach((entry) => {
    const src = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(src, dest);
    else fs.copyFileSync(src, dest);
  });
}

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function slugifyHeading(text) {
  return String(text)
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function parseFrontMatter(raw) {
  if (!raw.startsWith("---\n") && !raw.startsWith("---\r\n")) {
    return { meta: {}, body: raw };
  }
  const end = raw.indexOf("\n---", 4);
  if (end === -1) return { meta: {}, body: raw };
  const block = raw.slice(4, end).replace(/\r/g, "");
  const body = raw.slice(end + 4).replace(/^\r?\n/, "");
  const meta = {};
  block.split("\n").forEach((line) => {
    const kv = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (!kv) return;
    let value = kv[2];
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    meta[kv[1]] = value;
  });
  return { meta, body };
}

function pageHref(slug) {
  if (slug === "wiki-index") return "#/";
  if (slug === "map-guide") return "#/reading/map-guide";
  return "#/page/" + slug;
}

function renderInline(text, catalog) {
  const slots = [];
  function stash(html) {
    const token = "@@SLOT" + slots.length + "@@";
    slots.push(html);
    return token;
  }
  let src = String(text);
  src = src.replace(/`([^`]+)`/g, (_, code) => stash("<code>" + escapeHtml(code) + "</code>"));
  src = src.replace(/\[\[([^\]]+)\]\]/g, (_, slug) => {
    const clean = slug.trim();
    const page = catalog[clean];
    const label = page ? page.title : clean;
    const href = page ? page.href : pageHref(clean);
    return stash('<a class="wiki-link" href="' + href + '">' + escapeHtml(label) + "</a>");
  });
  src = src.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
    const safeHref = href.trim();
    const external = /^https?:\/\//i.test(safeHref);
    return stash(
      '<a href="' +
        escapeHtml(safeHref) +
        '"' +
        (external ? ' rel="noopener noreferrer"' : "") +
        ">" +
        escapeHtml(label) +
        "</a>"
    );
  });
  src = escapeHtml(src);
  src = src.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  src = src.replace(/(^|[^\*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>");
  slots.forEach((html, i) => {
    src = src.replace("@@SLOT" + i + "@@", html);
  });
  return src;
}

function renderMarkdown(markdown, catalog) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const html = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*$/.test(line)) {
      i += 1;
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2].trim();
      const id = slugifyHeading(text);
      html.push("<h" + level + (id ? ' id="' + id + '"' : "") + ">" + renderInline(text, catalog) + "</h" + level + ">");
      i += 1;
      continue;
    }
    const ul = line.match(/^\s*[-*+]\s+(.*)$/);
    const ol = line.match(/^\s*\d+\.\s+(.*)$/);
    if (ul || ol) {
      const ordered = Boolean(ol);
      html.push(ordered ? "<ol>" : "<ul>");
      while (i < lines.length) {
        const item = ordered ? lines[i].match(/^\s*\d+\.\s+(.*)$/) : lines[i].match(/^\s*[-*+]\s+(.*)$/);
        if (!item) break;
        html.push("<li>" + renderInline(item[1], catalog) + "</li>");
        i += 1;
      }
      html.push(ordered ? "</ol>" : "</ul>");
      continue;
    }
    const para = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^(#{1,6})\s+/.test(lines[i]) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      para.push(lines[i].trim());
      i += 1;
    }
    html.push("<p>" + renderInline(para.join(" "), catalog) + "</p>");
  }
  return html.join("\n");
}

function stripTags(html) {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function listMarkdown(dir) {
  if (!fs.existsSync(dir)) fail("missing directory " + path.relative(ROOT, dir));
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    .sort()
    .map((name) => path.join(dir, name));
}

const SOURCE_TITLES = {
  "walker-cuneiform": "C. B. F. Walker, Cuneiform",
  "cooper-sumerian": "Jerrold S. Cooper, Sumerian and Akkadian",
  "black-sumerian": "Jeremy Black and others, handbooks of Sumerian literature",
  "huehnergard-akkadian": "John Huehnergard, A Grammar of Akkadian",
  "allen-egyptian": "James P. Allen, Middle Egyptian",
  "loprieno-egyptian": "Antonio Loprieno, Ancient Egyptian",
  "fortson-indo-european": "Benjamin W. Fortson IV, Indo-European Language and Culture",
  "melchert-anatolian": "H. Craig Melchert, Anatolian historical phonology",
  "jamison-brereton-rigveda": "Stephanie W. Jamison and Joel P. Brereton, The Rigveda",
  "cardona-panini": "George Cardona, Panini studies",
  "burrow-sanskrit": "Thomas Burrow, The Sanskrit Language",
  "baxter-sagart-old-chinese": "William H. Baxter and Laurent Sagart, Old Chinese: A New Reconstruction",
  "qiu-chinese-writing": "Qiu Xigui, Chinese Writing",
  "hackett-phoenician": "Jo Ann Hackett, Phoenician and Punic",
  "daniels-bright-writing": "Peter T. Daniels and William Bright, eds., The World's Writing Systems",
  "folmer-aramaic": "Margaretha Folmer, The Aramaic Language in the Achaemenid Period",
  "beyer-aramaic": "Klaus Beyer, The Aramaic Language",
  "saenz-badillos-hebrew": "Angel Sáenz-Badillos, A History of the Hebrew Language",
  "joosten-hebrew": "Jan Joosten, The Verbal System of Biblical Hebrew",
  "kent-old-persian": "Roland G. Kent, Old Persian",
  "schmitt-old-persian": "Rüdiger Schmitt, studies of Old Persian inscriptions",
  "bonfante-etruscan": "Larissa Bonfante and Giuliano Bonfante, The Etruscan Language",
  "wallace-etruscan": "Rex E. Wallace, Zikh Rasna: A Manual of the Etruscan Language",
  "zvelebil-tamil": "Kamil Zvelebil, Tamil literary history",
  "steever-dravidian": "Sanford B. Steever, ed., The Dravidian Languages",
  "coe-maya": "Michael D. Coe and Mark Van Stone, Reading the Maya Glyphs",
  "horrocks-greek": "Geoffrey Horrocks, Greek: A History of the Language and its Speakers",
  "chadwick-linear-b": "John Chadwick, The Decipherment of Linear B",
  "clackson-horrocks-latin": "James Clackson and Geoffrey Horrocks, The Blackwell History of the Latin Language",
  "leonhardt-latin": "Jürgen Leonhardt, Latin: Story of a World Language",
  "stolper-elamite": "Matthew W. Stolper, Elamite",
  "huehnergard-ugaritic": "John Huehnergard, An Introduction to Ugaritic",
  "pardee-ugaritic": "Dennis Pardee, studies of Ugaritic texts",
  "hoffmann-forssman-avestan": "Karl Hoffmann and Bernhard Forssman, Avestische Laut- und Flexionslehre",
  "skjaervo-avestan": "Prods Oktor Skjærvø, introductions to Avestan",
  "layton-coptic": "Bentley Layton, A Coptic Grammar",
  "fischer-arabic": "Wolfdietrich Fischer, A Grammar of Classical Arabic",
  "versteegh-arabic": "Kees Versteegh, The Arabic Language",
  "lunt-ocs": "Horace G. Lunt, Old Church Slavonic Grammar",
  "schenker-slavonic": "Alexander M. Schenker, The Dawn of Slavic",
  "braune-gothic": "Wilhelm Braune, Gotische Grammatik",
  "bennett-gothic": "William H. Bennett, An Introduction to the Gothic Language",
  "adams-tocharian": "Douglas Q. Adams, A Dictionary of Tocharian B",
  "mallory-adams-indo-european": "J. P. Mallory and Douglas Q. Adams, The Oxford Introduction to Proto-Indo-European",
  "lockhart-nahuatl": "James Lockhart, Nahuatl as Written",
  "karttunen-nahuatl": "Frances Karttunen, An Analytical Dictionary of Nahuatl",
  "hill-old-tibetan": "Nathan W. Hill, studies of Old Tibetan",
  "becker-tibetan": "Tibetan literary histories cited on the sources page",
  "weninger-geez": "Stefan Weninger, surveys of Ge'ez",
  "ullendorff-ethiopia": "Edward Ullendorff, The Ethiopians",
};

function languageHtml(lang) {
  const sourceList = lang.sources
    .map((id) => escapeHtml(SOURCE_TITLES[id] || id))
    .join("; ");
  return [
    "<p><strong>Family.</strong> " + escapeHtml(lang.family) + "</p>",
    "<p><strong>Where.</strong> " + escapeHtml(lang.where) + "</p>",
    "<p><strong>When.</strong> " + escapeHtml(lang.when) + "</p>",
    "<p><strong>Writing.</strong> " + escapeHtml(lang.script) + "</p>",
    "<p><strong>Why it matters.</strong> " + escapeHtml(lang.why) + "</p>",
    "<p>The map can show a rough range for this language between " +
      escapeHtml(formatYear(lang.start)) +
      " and " +
      escapeHtml(formatYear(lang.end)) +
      ". That shape is a teaching overlay, not a surveyed border.</p>",
    "<p>Sources named for this sketch: " +
      sourceList +
      ". See <a href=\"#/reading/sources-and-licenses\">Sources and licenses</a>.</p>",
  ].join("\n");
}

function formatYear(year) {
  if (year < 0) return Math.abs(year) + " BCE";
  return year + " CE";
}

function buildIndexHtml(corpus) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Study Language</title>
  <meta name="description" content="Famous early languages, and a map of languages and borders through time.">
  <link rel="icon" href="./assets/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="./assets/site.css">
</head>
<body>
  <a class="skip" href="#view" id="skip-to-content">Skip to content</a>
  <div class="shell">
    <aside class="sidebar" id="sidebar">
      <a class="brand" href="#/">
        <span class="brand-kicker">A study site</span>
        <span class="brand-title">Study Language</span>
      </a>
      <nav class="nav" id="nav" aria-label="Site"></nav>
    </aside>
    <div class="main">
      <div class="topbar">
        <button class="menu-toggle icon-btn" id="menu-toggle" type="button" aria-label="Open navigation">Menu</button>
        <div class="crumbs">Famous early languages · map through time · ${corpus.counts.languages} language notes</div>
        <button class="icon-btn" id="theme-toggle" type="button">Dark</button>
      </div>
      <main id="view" tabindex="-1">
        <noscript>
          <h1>Study Language</h1>
          <p>This static site needs JavaScript for the map and hash routes. It contains ${corpus.counts.languages} language notes and ${corpus.counts.readings} readings.</p>
        </noscript>
      </main>
      <p class="footer-note">Historical borders and language ranges are uncertain, especially early on. The map shows the nearest available snapshot rather than a made-up border for every year. No analytics, cookies, or third-party scripts.</p>
    </div>
  </div>
  <script src="./assets/map.js"></script>
  <script src="./assets/app.js"></script>
</body>
</html>
`;
}

function verifyOutput(corpus) {
  const required = [
    path.join(OUT, "index.html"),
    path.join(OUT, ".nojekyll"),
    path.join(OUT, "assets", "site.css"),
    path.join(OUT, "assets", "app.js"),
    path.join(OUT, "assets", "map.js"),
    path.join(OUT, "data", "corpus.json"),
    path.join(OUT, "data", "maps", "meta.json"),
    path.join(OUT, "data", "maps", "countries-today.json"),
    path.join(OUT, "data", "maps", "families-today.json"),
  ];
  required.forEach((file) => {
    if (!fs.existsSync(file)) fail("missing build output " + path.relative(ROOT, file));
  });
  const html = readUtf8(path.join(OUT, "index.html"));
  if (!html.includes('href="./assets/site.css"') || !html.includes('src="./assets/app.js"')) {
    fail("index.html must use relative ./ asset paths");
  }
  if (/href="\/|src="\//.test(html)) fail("index.html contains a root-absolute asset path");
  if (corpus.languages.length < 16) fail("expected the famous early languages plus Latin and Greek");
  ["latin", "greek", "sumerian", "akkadian", "egyptian", "hittite", "mayan"].forEach((id) => {
    if (!corpus.languages.some((lang) => lang.id === id)) fail("missing language " + id);
  });
}

function main() {
  const languagesFile = path.join(DATA, "languages.json");
  const mapsMeta = path.join(DATA, "maps", "meta.json");
  if (!fs.existsSync(languagesFile)) fail("missing data/languages.json");
  if (!fs.existsSync(mapsMeta)) fail("missing data/maps/meta.json; run scripts/prepare-maps.js first");

  const languageData = JSON.parse(readUtf8(languagesFile));
  const meta = JSON.parse(readUtf8(mapsMeta));
  const catalog = {};
  const pages = [];

  function addPage(entry) {
    catalog[entry.slug] = entry;
    pages.push(entry);
  }

  addPage({
    slug: "wiki-index",
    type: "index",
    title: "Study Language",
    href: "#/",
    body: readUtf8(path.join(RESEARCH, "wiki", "index.md")),
  });

  listMarkdown(path.join(RESEARCH, "wiki", "readings")).forEach((file) => {
    const parsed = parseFrontMatter(readUtf8(file));
    const slug = parsed.meta.slug || path.basename(file, ".md");
    addPage({
      slug,
      type: "reading",
      title: parsed.meta.title || slug,
      href: "#/reading/" + slug,
      body: parsed.body,
      sourcePath: path.relative(ROOT, file).split(path.sep).join("/"),
    });
  });

  languageData.languages.forEach((lang) => {
    addPage({
      slug: lang.id,
      type: "language",
      title: lang.name,
      href: "#/language/" + lang.id,
      body: "",
      html: languageHtml(lang),
      language: lang,
    });
  });

  pages.forEach((page) => {
    if (!page.html) {
      page.html = renderMarkdown(page.body, catalog).replace(/^<h1\b[^>]*>[\s\S]*?<\/h1>\n?/, "");
    }
    page.text = stripTags(page.html);
    delete page.body;
  });

  const corpus = {
    title: "Study Language",
    counts: {
      languages: languageData.languages.length,
      readings: pages.filter((p) => p.type === "reading").length,
      pages: pages.length,
      snapshots: meta.snapshots.length,
    },
    coverage: meta.coverage,
    snapshots: meta.snapshots.map((snap) => ({ year: snap.year, file: snap.file, features: snap.features })),
    languages: languageData.languages,
    languageNote: languageData.note,
    pages: pages.map((page) => ({
      slug: page.slug,
      type: page.type,
      title: page.title,
      href: page.href,
      html: page.html,
      text: page.text,
    })),
  };

  rmDir(OUT);
  ensureDir(path.join(OUT, "assets"));
  ensureDir(path.join(OUT, "data"));
  fs.writeFileSync(path.join(OUT, ".nojekyll"), "");
  ["site.css", "app.js", "map.js", "favicon.svg"].forEach((name) => {
    const from = path.join(SITE_SRC, "assets", name);
    if (!fs.existsSync(from)) fail("missing site asset site/assets/" + name);
    fs.copyFileSync(from, path.join(OUT, "assets", name));
  });
  copyDir(path.join(DATA, "maps"), path.join(OUT, "data", "maps"));
  if (fs.existsSync(path.join(DATA, "licenses"))) {
    copyDir(path.join(DATA, "licenses"), path.join(OUT, "data", "licenses"));
  }
  fs.writeFileSync(path.join(OUT, "data", "corpus.json"), JSON.stringify(corpus));
  fs.writeFileSync(path.join(OUT, "data", "languages.json"), JSON.stringify(languageData));
  fs.writeFileSync(path.join(OUT, "index.html"), buildIndexHtml(corpus));
  verifyOutput(corpus);
  console.log(
    "built _site/: " +
      corpus.counts.languages +
      " languages, " +
      corpus.counts.readings +
      " readings, " +
      corpus.counts.snapshots +
      " snapshots"
  );
}

main();
