#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "_site");

function fail(message) {
  console.error("check failed: " + message);
  process.exit(1);
}

function read(file) {
  return fs.readFileSync(file, "utf8");
}

const build = spawnSync(process.execPath, [path.join(ROOT, "scripts", "build.js")], {
  cwd: ROOT,
  encoding: "utf8",
});
if (build.status !== 0) {
  process.stderr.write(build.stdout || "");
  process.stderr.write(build.stderr || "");
  fail("build.js exited " + build.status);
}

const html = read(path.join(OUT, "index.html"));
const css = read(path.join(OUT, "assets", "site.css"));
const app = read(path.join(OUT, "assets", "app.js"));
const map = read(path.join(OUT, "assets", "map.js"));
const corpus = JSON.parse(read(path.join(OUT, "data", "corpus.json")));
const meta = JSON.parse(read(path.join(OUT, "data", "maps", "meta.json")));

if (!html.includes("Study Language")) fail("index title missing");
if (!map.includes("year-range") || !map.includes("year-typed")) {
  fail("year control markup is missing from the client");
}
if (!map.includes("BCE") || !map.includes("nearest")) fail("year handling looks incomplete");
if (corpus.languages.length < 16) fail("too few languages");
if (corpus.counts.readings < 6) fail("expected readings on writing, spread, split, and death");
if (!meta.snapshots.length) fail("no historical snapshots");

meta.snapshots.forEach((snap) => {
  const file = path.join(OUT, "data", "maps", snap.file);
  if (!fs.existsSync(file)) fail("missing snapshot " + snap.file);
});

const bundled = [html, css, app, map].join("\n");
const banned = [
  "https://fonts.googleapis.com",
  "https://fonts.gstatic.com",
  "https://cdn.",
  "https://unpkg.com",
  "https://tile.",
  "leaflet",
  "googletagmanager",
  "google-analytics",
  "document.cookie",
];
banned.forEach((token) => {
  if (bundled.toLowerCase().includes(token.toLowerCase())) {
    fail("third-party or tracking token found: " + token);
  }
});

if (/fetch\(\s*['"]https?:\/\//.test(app) || /fetch\(\s*['"]https?:\/\//.test(map)) {
  fail("client scripts should not fetch remote URLs at runtime");
}
if (/src=["']https?:\/\//.test(html) || /href=["']https?:\/\/[^"']+\.(css|js|woff2?)/.test(html)) {
  fail("index.html loads a remote script, stylesheet, or font");
}

const years = meta.snapshots.map((s) => s.year);
function nearest(year) {
  let best = years[0];
  let bestDist = Math.abs(year - best);
  years.forEach((snap) => {
    const dist = Math.abs(year - snap);
    if (dist < bestDist || (dist === bestDist && snap < best)) {
      best = snap;
      bestDist = dist;
    }
  });
  return best;
}
if (nearest(750) !== 700 && nearest(750) !== 800) fail("nearest snapshot for 750 CE is wrong");
if (nearest(-750) !== -700 && nearest(-750) !== -1000) fail("nearest snapshot for 750 BCE is wrong");
if (nearest(1490) !== 1492 && nearest(1490) !== 1500) fail("nearest snapshot for 1490 is wrong");

console.log(
  "check passed: " +
    corpus.counts.languages +
    " languages, " +
    corpus.counts.readings +
    " readings, " +
    meta.snapshots.length +
    " snapshots"
);
