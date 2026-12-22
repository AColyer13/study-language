# Study Language

Famous early languages beside Latin and Greek, and a world map of languages and borders through time.

Intended address: [https://acolyer13.github.io/study-language/](https://acolyer13.github.io/study-language/)

The site is a zero-dependency static build. Node.js is the only requirement. No npm packages are used.

## Build

```bash
node scripts/build.js
node scripts/check.js
```

`scripts/build.js` writes `_site/`. `scripts/check.js` builds and then checks the output.

Open the built site through a local static server:

```bash
python3 -m http.server 8080 --directory _site
```

Then visit [http://localhost:8080](http://localhost:8080). Hash routes keep the site usable under a GitHub Pages project path.

## What the site contains

- Notes on famous early languages besides Latin and Greek, with Latin and Greek kept as reference points
- An interactive world map with a year slider and a typed year, including BCE and CE
- Historical borders from open snapshots; a year between snapshots shows the nearest snapshot
- Language or language-family colours, a legend, clickable region notes, and a text list for the selected year
- A toggle for today’s country borders, and a toggle for today’s language families
- Readings on writing, spread, split, and language death
- Source and license notes

## Map data

Bundled files in `data/maps/` are simplified derivatives:

- Historical borders: [aourednik/historical-basemaps](https://github.com/aourednik/historical-basemaps), GPL-3.0
- Today’s countries: Natural Earth 1:110m Admin 0, public domain
- Today’s language families: Glottography rendering of Asher and Moseley 2007, CC-BY-4.0

`scripts/prepare-maps.js` rebuilds those derivatives from the original downloads. The published site does not need that script, and it does not load map tiles, scripts, or fonts from other servers.

Historical borders and language ranges are uncertain, especially early on. The map says which snapshot is on screen.

## Publishing

GitHub Pages is not enabled by this repository’s first pull request. Pull-request workflow runs build and check only.

After Pages is enabled to serve the `gh-pages` branch, pushes to `main` run `.github/workflows/publish-gh-pages.yml`, which builds the site and publishes `_site/` to `gh-pages`.
