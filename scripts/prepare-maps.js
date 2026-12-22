#!/usr/bin/env node
"use strict";

/**
 * One-time data prep. Reads downloaded source files from MAP_SRC
 * (default /tmp/mapdata) and writes simplified, classified GeoJSON
 * into data/maps/. The site build does not need the original files.
 *
 * Sources:
 * - aourednik/historical-basemaps (GPL-3.0)
 * - Natural Earth 1:110m Admin 0 countries (public domain)
 * - Glottography asher2007world contemporary families (CC-BY-4.0)
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SRC = process.env.MAP_SRC || "/tmp/mapdata";
const OUT = path.join(ROOT, "data", "maps");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
}

function dist2(a, b) {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return dx * dx + dy * dy;
}

function perpDist2(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist2(p, a);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return dist2(p, [a[0] + t * dx, a[1] + t * dy]);
}

function douglasPeucker(points, tol2) {
  if (points.length <= 2) return points.slice();
  let maxD = 0;
  let idx = 0;
  const last = points.length - 1;
  for (let i = 1; i < last; i += 1) {
    const d = perpDist2(points[i], points[0], points[last]);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD > tol2) {
    const left = douglasPeucker(points.slice(0, idx + 1), tol2);
    const right = douglasPeucker(points.slice(idx), tol2);
    return left.slice(0, -1).concat(right);
  }
  return [points[0], points[last]];
}

function roundCoord(pt, digits) {
  const f = 10 ** digits;
  return [Math.round(pt[0] * f) / f, Math.round(pt[1] * f) / f];
}

function simplifyRing(ring, tol, digits) {
  if (!ring || ring.length < 4) return null;
  const cleaned = [];
  ring.forEach((pt) => {
    if (!Array.isArray(pt) || pt.length < 2) return;
    const next = roundCoord(pt, digits);
    const prev = cleaned[cleaned.length - 1];
    if (!prev || prev[0] !== next[0] || prev[1] !== next[1]) cleaned.push(next);
  });
  if (cleaned.length < 4) return null;
  if (cleaned[0][0] !== cleaned[cleaned.length - 1][0] || cleaned[0][1] !== cleaned[cleaned.length - 1][1]) {
    cleaned.push(cleaned[0].slice());
  }
  const simplified = douglasPeucker(cleaned, tol * tol).map((pt) => roundCoord(pt, digits));
  if (simplified.length < 4) return null;
  if (
    simplified[0][0] !== simplified[simplified.length - 1][0] ||
    simplified[0][1] !== simplified[simplified.length - 1][1]
  ) {
    simplified.push(simplified[0].slice());
  }
  return simplified.length >= 4 ? simplified : null;
}

function ringArea(ring) {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  }
  return Math.abs(area / 2);
}

function simplifyPolygon(rings, tol, digits, minArea) {
  const out = [];
  rings.forEach((ring, i) => {
    const simple = simplifyRing(ring, tol, digits);
    if (!simple) return;
    if (i === 0 && ringArea(simple) < minArea) return;
    out.push(simple);
  });
  return out.length ? out : null;
}

function simplifyGeometry(geom, tol, digits, minArea) {
  if (!geom) return null;
  if (geom.type === "Polygon") {
    const poly = simplifyPolygon(geom.coordinates, tol, digits, minArea);
    return poly ? { type: "Polygon", coordinates: poly } : null;
  }
  if (geom.type === "MultiPolygon") {
    const polys = [];
    geom.coordinates.forEach((rings) => {
      const poly = simplifyPolygon(rings, tol, digits, minArea);
      if (poly) polys.push(poly);
    });
    if (!polys.length) return null;
    if (polys.length === 1) return { type: "Polygon", coordinates: polys[0] };
    return { type: "MultiPolygon", coordinates: polys };
  }
  return null;
}

function flattenPolygons(geom) {
  if (!geom) return [];
  if (geom.type === "Polygon") return [geom.coordinates];
  if (geom.type === "MultiPolygon") return geom.coordinates;
  return [];
}

function pointInRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi + 0.0) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygon(pt, rings) {
  if (!rings.length || !pointInRing(pt, rings[0])) return false;
  for (let i = 1; i < rings.length; i += 1) {
    if (pointInRing(pt, rings[i])) return false;
  }
  return true;
}

function pointInGeometry(pt, geom) {
  return flattenPolygons(geom).some((rings) => pointInPolygon(pt, rings));
}

function representativePoint(geom) {
  const polys = flattenPolygons(geom);
  let best = null;
  let bestArea = -1;
  polys.forEach((rings) => {
    const area = ringArea(rings[0] || []);
    if (area > bestArea) {
      bestArea = area;
      best = rings;
    }
  });
  if (!best || !best[0] || !best[0].length) return null;
  const ring = best[0];
  let x = 0;
  let y = 0;
  const n = ring.length - 1;
  for (let i = 0; i < n; i += 1) {
    x += ring[i][0];
    y += ring[i][1];
  }
  const centroid = [x / n, y / n];
  if (pointInPolygon(centroid, best)) return centroid;
  for (let i = 0; i < n; i += 1) {
    const mid = [(ring[i][0] + centroid[0]) / 2, (ring[i][1] + centroid[1]) / 2];
    if (pointInPolygon(mid, best)) return mid;
  }
  return ring[0];
}

const FAMILY_RULES = [
  { family: "Indo-European", language: "Greek", re: /greek|hellen|macedon|byzantin|seleucid|pergamon|bactria|bospor/i },
  { family: "Indo-European", language: "Latin / Romance", re: /roman|rome|latin|byzantium|papal|venice|genoa|florence|milan|naples|savoy|castil|aragon|aragón|portugal|spain|france|french|burgundy|burgandy|normandy|holy roman|habsburg|austria|belgium|netherlands|dutch|batavian|walloon/i },
  { family: "Indo-European", language: "Iranian", re: /achaemenid|persia|parthia|sasan|sassan|median|bactria|sogd|khwarezm|khiva|bukhara|bokhara|afghanistan|iran|kurd|scyth|saka|alan|osset|pashtun/i },
  { family: "Indo-European", language: "Indo-Aryan", re: /maurya|gupta|magadha|kosala|kuru|pancala|vatsa|kasi|avanti|gandh|hindu|mughal|delhi|bengal|maratha|british raj|india|pakistan|bangladesh|nepal|sinh|ceylon|sri lanka|satavahan|chola|pandya|pallava|chalukya|pala|gurjara|chola|vijayanagar|ahmadnagar|bijapur|golkonda|bidar|berar|kalinga/i },
  { family: "Indo-European", language: "Celtic", re: /celt|gaul|brittany|britany|ireland|irlanda|wales|scotland|pict|armorica|celtiber/i },
  { family: "Indo-European", language: "Germanic", re: /german|goth|vandal|frank|caroling|saxo|angle|england|english|britain|british|scotland|denmark|norway|sweden|norse|viking|northmen|holy roman|prussia|hanover|bavaria|saxony|austria|iceland|netherlands|dutch|flem/i },
  { family: "Indo-European", language: "Slavic", re: /slav|rus|russia|moscow|poland|polish|bohemia|czech|slovak|serbia|croatia|bulgaria|bulgar|ukraine|belarus|byelarus|yugoslavia|bosnia|montenegro|macedonia|pomeran|milograd/i },
  { family: "Indo-European", language: "Baltic", re: /balt|lithuan|latvia|curonian|prussian.?balt|sambian/i },
  { family: "Indo-European", language: "Armenian", re: /armenia|artsakh|cilicia/i },
  { family: "Indo-European", language: "Albanian", re: /albania/i },
  { family: "Afro-Asiatic", language: "Egyptian / Coptic", re: /egypt|coptic/i },
  { family: "Afro-Asiatic", language: "Semitic", re: /akkad|babylon|assyria|sumer.?akkad|canaan|phoenic|israel|judea|hebrew|arame|arab|abbasid|umayyad|caliph|mamluk|mamluke|ottoman|yemen|oman|saudi|iraq|syria|lebanon|jordan|kuwait|qatar|bahrain|emirates|morocco|algeria|tunisia|libya|carthag|punic|himyar|saba|hadramaut|nabat|axum|aksum|ethiopia|abyssinia|eritrea|amhara|geez|ge'ez|adl|adal|hausa.?no/i },
  { family: "Afro-Asiatic", language: "Berber / Cushitic / Chadic", re: /berber|amazigh|numidia|mauretan|guanches|cushit|somali|oromo|beja|blemm|hausa|chadic|kanem|bornu|air\b/i },
  { family: "Sumerian (isolate)", language: "Sumerian", re: /\bur\b|sumer|lagash|uruk|city-states/i },
  { family: "Elamite (isolate)", language: "Elamite", re: /elam/i },
  { family: "Hurro-Urartian", language: "Hurrian / Urartian", re: /hurrian|urartu|mitanni/i },
  { family: "Indo-European", language: "Hittite / Anatolian", re: /hittite|hattusa|anatolian tribes|lydia|lycia|phrygia/i },
  { family: "Isolate / unclassified", language: "Etruscan", re: /etrur/i },
  { family: "Dravidian", language: "Dravidian / Tamil", re: /dravid|tamil|chola|pandya|chera|pallava|kerala|tamil nadu|karnataka|andhra|telugu|kannada/i },
  { family: "Sino-Tibetan", language: "Chinese", re: /china|chinese|xia|shang|zhou|qin|han\b|tang|song|ming|qing|yuan.?china|jin\b|wei\b|wu\b|shu\b|sui\b|tibet|burma|myanmar|burmese|bagan|nanzhao|nan chao|xixia|taiwan/i },
  { family: "Japonic", language: "Japanese", re: /japan|yamato|jōmon|jomon|yayoi|ryukyu/i },
  { family: "Koreanic", language: "Korean", re: /korea|kogu|goguryeo|silla|baekje|paekche|gaya|balhae|joseon|choson/i },
  { family: "Austroasiatic", language: "Austroasiatic", re: /khmer|cambodia|chen-la|chenla|vietnam|annam|dai viet|đại việt|champa|mon\b|dvaravati|austro-asiatic|khasi|munda/i },
  { family: "Tai-Kadai", language: "Tai", re: /thai|siam|ayutthaya|laos|shan|zhuang/i },
  { family: "Austronesian", language: "Austronesian", re: /austrones|malay|indonesia|java|sumatra|borneo|philippines|filipino|tagalog|malacca|aceh|brunei|madagascar|malagasy|maori|hawaii|polynes|micronesi|melanes.?austr|taiwan.?austr|champa|mataram|srivijaya/i },
  { family: "Turkic", language: "Turkic", re: /turk|ottoman|seljuk|seljuq|khazar|uyghur|uighur|gokturk|göktürk|kipchak|cuman|tatar|crimea|kazakh|uzbek|kyrgyz|turkmen|azerbaijan|golden horde|chagatai|timurid|mughal.?turk|white sheep|black sheep|sibir/i },
  { family: "Mongolic", language: "Mongolic", re: /mongol|yuan|ilkhan|golden horde.?mongol|oirat|kalmyk/i },
  { family: "Uralic", language: "Uralic", re: /finn|finland|estonia|hungary|magyar|saami|sami|ural|mordvin|mari\b|komi|khanty|mansi|nenets|samoyed/i },
  { family: "Niger-Congo / Atlantic-Congo", language: "Niger-Congo", re: /bantu|ghana|mali|songhai|songhay|congo|angola|zimbabwe|zulu|xhosa|yoruba|igbo|akan|asante|benin|dahomey|senegal|gambia|guinea|cameroon|kenya|tanzania|uganda|buganda|rwanda|burundi|mozambique|zambia|malawi|botswana|namibia.?bantu|swahili|kongo|luba|kuba|bagirmi.?maybe/i },
  { family: "Nilo-Saharan", language: "Nilo-Saharan", re: /nilo|nubia|kerma|meroe|kush|alwa|makuria|makkura|funj|songhai.?maybe|kanuri|dinka|nuer|maasai|luo/i },
  { family: "Khoe-Kwadi / isolate", language: "Khoisan (areal)", re: /khoi|san\b|khoisan/i },
  { family: "Mayan", language: "Mayan", re: /maya|yucatan|guatemala.?maya|cholan|kiche|k'iche|tzotzil|tzeltal|mam\b|ch'ol/i },
  { family: "Uto-Aztecan", language: "Nahuan / Uto-Aztecan", re: /aztec|mexica|nahua|toltec|teotihuacan|hopi|yaqui|mayo|pima|tarahumara|huichol|comanche|shoshone|paiute|ute\b/i },
  { family: "Oto-Manguean", language: "Oto-Manguean", re: /zapotec|mixtec|otomi|monte albán|monte alban|ñuu savi/i },
  { family: "Quechuan", language: "Quechua", re: /inca|quechua|tahuantinsuyu|huari|wari|chavin|chavín/i },
  { family: "Aymaran", language: "Aymara", re: /aymara|tiwanaku|tiahuanaco/i },
  { family: "Eskimo-Aleut", language: "Inuit / Yupik / Aleut", re: /inuit|inuk|yupik|aleut|eskimo|paleo-inuit|dorset|thule|alutiiq/i },
  { family: "Na-Dene", language: "Athabaskan / Tlingit", re: /athabas|athabascan|navajo|apache|tlingit|eyak|dene|haida.?no/i },
  { family: "Algic", language: "Algonquian", re: /algon|cree|ojibw|anishina|blackfoot|cheyenne|arapaho|mikmaq|micmac|abenaki|abnaki|wampanoag|lenape|delaware|shawnee/i },
  { family: "Iroquoian", language: "Iroquoian", re: /iroquois|haudenosaunee|cherokee|huron|wyandot|mohawk|seneca|oneida|onondaga|cayuga|tuscarora/i },
  { family: "Siouan", language: "Siouan", re: /sioux|lakota|dakota|nakota|crow|hidatsa|mandan|osage|omaha|winnebago|ho-chunk|catawba|biloxi/i },
  { family: "Muskogean", language: "Muskogean", re: /muskog|creek|choctaw|chickasaw|seminole|alabama\b|apeche.?no/i },
  { family: "Pama-Nyungan / Australian", language: "Australian languages", re: /australia|aboriginal|arrernte|yolngu|tasmania/i },
  { family: "Papuan (areal)", language: "Papuan languages", re: /papua|new guinea/i },
  { family: "Indo-European", language: "English (colonial)", re: /united states|usa\b|canada|australia|new zealand|jamaica|bahamas|barbados|belize/i },
  { family: "Tupian / Arawakan / other American", language: "Indigenous American", re: /amazon|andean hunter|caribbean hunter|arawak|tupi|guarani|mapuche|araucan|yanomami|carib/i },
  { family: "Paleosiberian / isolate", language: "Ainu and Paleosiberian", re: /ainu|paleo-siberian|chukchi|yukagir|ket\b|nivkh/i },
  { family: "Indus / unknown", language: "Indus language (unknown)", re: /indus/i },
  { family: "Minoan / unknown", language: "Minoan (undeciphered)", re: /minoan|cycladic/i },
  { family: "Afro-Asiatic", language: "Semitic", re: /semites|aghlabid|córdoba|cordoba|muscat|islamic states|islamic city/i },
  { family: "Indo-European", language: "Italic / Romance", re: /sabini|samnites|boii|dacia|illyrians|lombard|navarre|swiss|united kingdom|italy|greece|moldova|slovenia|luxembourg|argentina|bolivia|brazil|chile|colombia|costa rica|cuba|dominican|ecuador|el salvador|guatemala|guyana|haiti|honduras|mexico|nicaragua|panama|paraguay|peru|uruguay|venezuela|puerto rico|martinique|guadeloupe/i },
  { family: "Indo-European", language: "Greek", re: /^greece$/i },
  { family: "Indo-European", language: "Germanic", re: /danes|essex|kent|mercіa|mercia|northumbria|wessex|scots|welsh|kalmar|teutonic/i },
  { family: "Indo-European", language: "Slavic", re: /novgorod|pskov|ryazan/i },
  { family: "Indo-European", language: "Indo-Aryan", re: /chauhans|rashtrakuta|vallabhi|rajput|rajastan|orissa|simhala/i },
  { family: "Sino-Tibetan", language: "Tibeto-Burman", re: /pyu|pegu|bhutan/i },
  { family: "Kartvelian", language: "Georgian", re: /georgia/i },
  { family: "Uralic", language: "Saami", re: /sámi|sami/i },
  { family: "Turkic", language: "Turkic", re: /bashkirs|white horde|tungus.?no/i },
  { family: "Mongolic / Tungusic", language: "Xiongnu / steppe (disputed)", re: /xiongnu|yueban|avars|proto-altaic/i },
  { family: "Niger-Congo / Atlantic-Congo", language: "Niger-Congo", re: /mossi|oyo|ndongo|mwenemutapa|merina|ivory coast|liberia|sierra leone|togo|nigeria|burkina|gabon|zaire|lesotho|swaziland|south africa|namibia|central african|west african cereal/i },
  { family: "Afro-Asiatic", language: "Cushitic / Semitic / Chadic", re: /chad|niger|mauritania|sudan|djibouti|western sahara/i },
  { family: "Uncertain / local languages", language: "Olmec language (unknown)", re: /olmec/i },
  { family: "Quechuan / Andean", language: "Andean languages", re: /moche|nazca|chorrera|norte chico|valdivia|chinchorro/i },
  { family: "Algic / Iroquoian / other", language: "Indigenous North American", re: /hopewell|adena|mississipp|natchez|nez perce|pomo|inuit|inuk|mi'kmaq|mikmaq|beothuk|tlinoit|tlingit/i },
  { family: "Indo-European", language: "Iranian", re: /tajikistan/i },
  { family: "Austronesian", language: "Austronesian", re: /fiji|samoa|tuʻi tonga|tonga|hainan/i },
  { family: "Koreanic", language: "Korean", re: /parhae/i },
];

function classifyName(name, subject, partof) {
  const blob = [name, subject, partof].filter(Boolean).join(" | ");
  if (!blob.trim()) {
    return {
      family: "Uncertain / local languages",
      language: "Unnamed region",
      confidence: "low",
    };
  }
  for (let i = 0; i < FAMILY_RULES.length; i += 1) {
    const rule = FAMILY_RULES[i];
    if (rule.re.test(blob)) {
      return { family: rule.family, language: rule.language, confidence: "approximate" };
    }
  }
  if (/hunter|gatherer|forag|culture|neolithic|mesolithic|pastoral|nomad|tribe|peoples|chiefdom/i.test(blob)) {
    return {
      family: "Indigenous / local languages",
      language: name || subject || "Local languages",
      confidence: "low",
    };
  }
  return {
    family: "Uncertain / local languages",
    language: name || subject || "Local languages",
    confidence: "low",
  };
}

function simplifyCollection(fc, tol, digits, minArea, extraProps) {
  const features = [];
  (fc.features || []).forEach((feature, index) => {
    const geom = simplifyGeometry(feature.geometry, tol, digits, minArea);
    if (!geom) return;
    const props = Object.assign({}, extraProps ? extraProps(feature, index) : {}, {});
    features.push({ type: "Feature", properties: props, geometry: geom });
  });
  return { type: "FeatureCollection", features };
}

function prepareHistorical() {
  const index = readJson(path.join(SRC, "index.json"));
  const snapshots = [];
  index.years.forEach((entry) => {
    const srcFile = path.join(SRC, "geojson", entry.filename);
    if (!fs.existsSync(srcFile)) {
      throw new Error("missing " + srcFile);
    }
    const raw = readJson(srcFile);
    const year = entry.year;
    const tol = year >= 1492 ? 0.18 : 0.22;
    const features = [];
    raw.features.forEach((feature, i) => {
      const geom = simplifyGeometry(feature.geometry, tol, 2, 0.04);
      if (!geom) return;
      const p = feature.properties || {};
      const name = (p.NAME || p.ABBREVN || "").trim();
      const subject = (p.SUBJECTO || "").trim();
      const partof = (p.PARTOF || "").trim();
      const classified = classifyName(name, subject, partof);
      features.push({
        type: "Feature",
        properties: {
          id: "h" + year + "-" + i,
          name: name || subject || "Unnamed region",
          subject: subject || name || "",
          partOf: partof || "",
          precision: p.BORDERPRECISION == null ? null : Number(p.BORDERPRECISION),
          family: classified.family,
          language: classified.language,
          confidence: classified.confidence,
        },
        geometry: geom,
      });
    });
    const outName = "world_" + String(year).replace("-", "bc") + ".json";
    writeJson(path.join(OUT, "historical", outName), { type: "FeatureCollection", features });
    snapshots.push({
      year,
      file: "historical/" + outName,
      features: features.length,
      sourceFile: entry.filename,
    });
    console.log("historical", year, features.length, "features");
  });
  snapshots.sort((a, b) => a.year - b.year);
  return snapshots;
}

function prepareCountries(families) {
  const raw = readJson(path.join(SRC, "ne_110m_admin_0_countries.geojson"));
  const features = [];
  raw.features.forEach((feature, i) => {
    const geom = simplifyGeometry(feature.geometry, 0.08, 2, 0.01);
    if (!geom) return;
    const p = feature.properties || {};
    const name = p.NAME || p.ADMIN || p.NAME_LONG || "Country";
    const pt = representativePoint(geom);
    let family = "Uncertain / local languages";
    let language = name;
    if (pt) {
      const hits = families.features.filter((f) => pointInGeometry(pt, f.geometry));
      const hit =
        hits.find((f) => f.properties.group !== "Other families and isolates") || hits[0];
      if (hit) {
        family = hit.properties.group || hit.properties.name;
        language = hit.properties.name;
      } else {
        const classified = classifyName(name, p.ADMIN || "", p.CONTINENT || "");
        family = classified.family;
        language = classified.language;
      }
    }
    features.push({
      type: "Feature",
      properties: {
        id: "c-" + (p.ADM0_A3 || p.ISO_A3 || i),
        name,
        admin: p.ADMIN || name,
        iso: p.ISO_A3_EH || p.ISO_A3 || p.ADM0_A3 || "",
        continent: p.CONTINENT || "",
        family,
        language,
        confidence: "modern-proxy",
      },
      geometry: geom,
    });
  });
  writeJson(path.join(OUT, "countries-today.json"), { type: "FeatureCollection", features });
  console.log("countries", features.length);
  return features.length;
}

const MAJOR_GROUPS = {
  "Indo-European": "Indo-European",
  "Afro-Asiatic": "Afro-Asiatic",
  "Sino-Tibetan": "Sino-Tibetan",
  "Atlantic-Congo": "Niger-Congo / Atlantic-Congo",
  Austronesian: "Austronesian",
  Dravidian: "Dravidian",
  Turkic: "Turkic",
  Uralic: "Uralic",
  Austroasiatic: "Austroasiatic",
  "Tai-Kadai": "Tai-Kadai",
  Japonic: "Japonic",
  Koreanic: "Koreanic",
  Mongolic: "Mongolic",
  Mayan: "Mayan",
  "Uto-Aztecan": "Uto-Aztecan",
  "Oto-Manguean": "Oto-Manguean",
  Quechuan: "Quechuan",
  Aymaran: "Aymaran",
  "Eskimo-Aleut": "Eskimo-Aleut",
  "Athabaskan-Eyak-Tlingit": "Na-Dene",
  Algic: "Algic",
  Iroquoian: "Iroquoian",
  Siouan: "Siouan",
  Muskogean: "Muskogean",
  "Pama-Nyungan": "Pama-Nyungan / Australian",
  "Nuclear Trans New Guinea": "Papuan (areal)",
  Tupian: "Tupian / Arawakan / other American",
  Arawakan: "Tupian / Arawakan / other American",
  Cariban: "Tupian / Arawakan / other American",
  "Nilo-Saharan": "Nilo-Saharan",
  Nilotic: "Nilo-Saharan",
  "Central Sudanic": "Nilo-Saharan",
  Saharan: "Nilo-Saharan",
  Songhay: "Nilo-Saharan",
  "Khoe-Kwadi": "Khoe-Kwadi / isolate",
  Kxa: "Khoe-Kwadi / isolate",
  Tuu: "Khoe-Kwadi / isolate",
  Basque: "Isolate / unclassified",
  "Abkhaz-Adyge": "Northwest Caucasian",
  "Nakh-Daghestanian": "Northeast Caucasian",
  Kartvelian: "Kartvelian",
  Ainu: "Paleosiberian / isolate",
  "Chukotko-Kamchatkan": "Paleosiberian / isolate",
  Yeniseian: "Paleosiberian / isolate",
  Yukaghir: "Paleosiberian / isolate",
  Mande: "Niger-Congo / Atlantic-Congo",
};

function groupFamily(title) {
  if (MAJOR_GROUPS[title]) return MAJOR_GROUPS[title];
  if (/indo-european/i.test(title)) return "Indo-European";
  return "Other families and isolates";
}

function prepareFamilies() {
  const raw = readJson(path.join(SRC, "families.geojson"));
  const features = [];
  raw.features.forEach((feature, i) => {
    const geom = simplifyGeometry(feature.geometry, 0.25, 2, 0.05);
    if (!geom) return;
    const title = (feature.properties && (feature.properties.title || feature.properties.name)) || "Unknown family";
    features.push({
      type: "Feature",
      properties: {
        id: "f-" + i,
        name: title,
        group: groupFamily(title),
        glottocode: (feature.properties && feature.properties["cldf:languageReference"]) || "",
        family: groupFamily(title),
        language: title,
        confidence: "contemporary-atlas",
      },
      geometry: geom,
    });
  });
  const fc = { type: "FeatureCollection", features };
  writeJson(path.join(OUT, "families-today.json"), fc);
  console.log("families", features.length);
  return fc;
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const snapshots = prepareHistorical();
  const families = prepareFamilies();
  const countryCount = prepareCountries(families);
  const meta = {
    prepared: new Date().toISOString().slice(0, 10),
    coverage: { minYear: -10000, maxYear: 2026 },
    interpolation: "nearest-snapshot",
    notes: [
      "Historical borders come from aourednik/historical-basemaps snapshots. A requested year uses the nearest snapshot; borders are not morphed between years.",
      "Language family colours on historical snapshots are approximate classifications of polity or culture names, not surveyed speaker maps.",
      "Today's language-family layer is a simplified Glottography rendering of Asher and Moseley 2007 contemporary speaker areas.",
      "Today's country layer is Natural Earth 1:110m Admin 0, public domain, de facto boundaries.",
    ],
    sources: {
      historicalBasemaps: {
        name: "aourednik/historical-basemaps",
        license: "GPL-3.0",
        url: "https://github.com/aourednik/historical-basemaps",
      },
      naturalEarth: {
        name: "Natural Earth 1:110m Admin 0 Countries",
        license: "Public domain",
        url: "https://www.naturalearthdata.com/",
      },
      glottography: {
        name: "Glottography asher2007world contemporary families",
        license: "CC-BY-4.0",
        url: "https://github.com/Glottography/asher2007world",
        citation: "Asher, R. E. and Christopher J. Moseley (eds.) 2007. Atlas of the World's Languages. 2nd edn. Routledge. Derived dataset: Glottography Consortium.",
      },
    },
    snapshots,
    countryCount,
    familyCount: families.features.length,
  };
  writeJson(path.join(OUT, "meta.json"), meta);
  console.log("wrote", snapshots.length, "snapshots");
}

main();
