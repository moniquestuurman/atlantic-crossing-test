// ==================================================
// MAUI - ATLANTIC CROSSING TESTSCRIPT 2.15.2
// Scriptable widget voor iPhone en iPad
//
// GPS: Garmin MapShare
// Accu / actuele wind / solar / AIS: Maui API
// Weer-ETA: Open-Meteo wind + oceaanstroming
//
// Vertrek: 11 december 2026 om 14:00 Nederlandse tijd (13:00 UTC)
// Route: Mindelo -> Barbados
// Boot: Bavaria 38 Cruiser
//
// Achtergrondmodi:
// - Kerstmodus: 25 en 26 december; wisselt elke 10 minuten.
// - Kerstman komt tweemaal zo vaak voor als iedere andere kerstafbeelding.
// - Halverwege: 49% t/m 56% routevoortgang.
// - We zijn er bijna: vanaf 90% routevoortgang.
// - We zijn er: binnen 3 NM van Barbados; blijft daarna actief.
// - Kerstmodus heeft altijd voorrang.
// - MAUI is tijdens kerst rood, groen, rood, groen.
//
// Wijzigingen 2.14:
// - Stroming van Open-Meteo is km/u: omrekening naar knopen gecorrigeerd.
// - Vertrektijd vast in UTC (13:00Z), onafhankelijk van tijdzone toestel.
// - Voortgangsbalk toont nu ook het grijze resterende deel.
// - Nieuwste GPS-punt MET geldige fix wordt gebruikt.
// - Kaarttegels parallel geladen en lokaal gecachet.
// - Garmin-respons en Maui-data worden gecachet.
// - Kortere timeouts.
// - Polar-kalibratie op gemiddelde snelheid van de laatste uren.
// - Meer marge tussen widgetrand, tekst en kaart.
// - Weer-ETA loopt door op een tweede regel.
// - Ongebruikte code opgeruimd.
//
// Let op:
// Het Bavaria-snelheidsmodel is een benadering.
// Geen officieel polar diagram. De Weer-ETA gaat uit van een rechte koers
// naar Barbados (geen gijp/VMG-optimalisatie), en is daardoor eerder
// een ondergrens dan een voorspelling.
// Niet gebruiken als navigatie- of veiligheidsinformatie.
// ==================================================

// ==================================================
// TESTINSTELLING
// Kies: "standaard", "halverwege", "bijna", "aangekomen",
//       "kerst" of "uit" (automatische werking).
// ==================================================
const TEST_MODUS = "halverwege";

const BASE = "https://pimstolk.github.io/maui.github.io/data/";

const NU_URL = BASE + "nu.json";
const GARMIN_URL =
  "https://share.garmin.com/Feed/Share/2EMP9EO68Q" +
  "?d1=2026-12-11T13:00:00Z";

const WEATHER_URL = "https://api.open-meteo.com/v1/forecast";
const MARINE_URL = "https://marine-api.open-meteo.com/v1/marine";

const DEPARTURE = new Date(Date.UTC(2026, 11, 11, 13, 0, 0));

const START = {lat: 16.886, lon: -24.987};
const DEST = {lat: 13.097, lon: -59.617};

const MAP_W = 665;
const MAP_H = 245;
const MAP_DISPLAY_H = 120;
const TILE = 256;

const WIDGET_PAD_TOP = 16;
const WIDGET_PAD_SIDE = 20;
const WIDGET_PAD_BOTTOM = 14;
const TEXT_INDENT = 8;

const BAR_W = 280;

const WEATHER_FORECAST_DAYS = 16;
const WEATHER_ROUTE_POINTS = 6;
const WEATHER_STEP_HOURS = 1;

const KMH_TO_KN = 0.539957;
const CALIBRATION_HOURS = 6;

const C = {
  bg: new Color("#101C2B"),
  white: Color.white(),
  muted: new Color("#A9BACB"),
  yellow: new Color("#FFD43B"),
  blue: new Color("#38A9FF"),
  red: new Color("#FF625C"),
  grey: new Color("#AAB5C0"),
  green: new Color("#45D69B")
};

// ==================================================
// ACHTERGRONDMODI
// ==================================================

const IMAGE_BASE =
  "https://raw.githubusercontent.com/moniquestuurman/atlantic-crossing/main/widget/images/";

const KERST_AFBEELDINGEN = [
  IMAGE_BASE + "kerst/beer.jpeg",
  IMAGE_BASE + "kerst/kerstman.png",
  IMAGE_BASE + "kerst/eland.png",
  IMAGE_BASE + "kerst/kerstboom.png",
  IMAGE_BASE + "kerst/pinguin.jpeg",
  IMAGE_BASE + "kerst/kerstman.png",
  IMAGE_BASE + "kerst/koekenmannetje.png",
  IMAGE_BASE + "kerst/rendieren.jpeg"
];

const PROGRESS_AFBEELDINGEN = {
  halfway: IMAGE_BASE + "progress/50procent.jpeg",
  almost: IMAGE_BASE + "progress/landinzicht.jpeg",
  arrived: IMAGE_BASE + "progress/finish.jpeg"
};

const KERST_WISSEL_INTERVAL_MS = 10 * 60 * 1000;
const AANKOMST_GRENS_NM = 3;

function isKerstmodus(date) {
  return (
    date.getMonth() === 11 &&
    (date.getDate() === 25 || date.getDate() === 26)
  );
}

function kerstAfbeeldingIndex(date) {
  const interval = Math.floor(
    date.getTime() / KERST_WISSEL_INTERVAL_MS
  );

  return ((interval % KERST_AFBEELDINGEN.length) +
    KERST_AFBEELDINGEN.length) %
    KERST_AFBEELDINGEN.length;
}

function bestemmingBereikt(remaining) {
  const cacheName = "bestemming-bereikt.txt";
  let reached = readCacheText(cacheName) === "true";

  if (!reached && Number.isFinite(remaining) &&
      remaining <= AANKOMST_GRENS_NM) {
    reached = true;
    writeCacheText(cacheName, "true");
  }

  return reached;
}

async function laadAchtergrond(widget, url, label) {
  try {
    const request = new Request(url);
    request.timeoutInterval = 15;

    const afbeelding = await request.loadImage();
    widget.backgroundImage = afbeelding;

    console.log(label + " geladen: " + url);
    return true;

  } catch (e) {
    console.log(label + " laden mislukt: " + e);
    widget.backgroundColor = C.bg;
    return false;
  }
}

async function stelAchtergrondIn(widget, date, progress, remaining, testMode = "uit") {
  const forced = testMode !== "uit";

  // In testmodus wordt uitsluitend de gekozen achtergrond getoond.
  if (forced && testMode === "kerst") {
    const index = kerstAfbeeldingIndex(date);
    await laadAchtergrond(widget, KERST_AFBEELDINGEN[index], "TEST kerst");
    return "kerst";
  }

  if (!forced && isKerstmodus(date)) {
    const index = kerstAfbeeldingIndex(date);
    await laadAchtergrond(widget, KERST_AFBEELDINGEN[index], "Kerstachtergrond");
    return "kerst";
  }

  widget.backgroundColor = C.bg;

  let url = null;
  let mode = "standaard";

  if (forced) {
    mode = testMode;
    if (testMode === "halverwege") url = PROGRESS_AFBEELDINGEN.halfway;
    else if (testMode === "bijna") url = PROGRESS_AFBEELDINGEN.almost;
    else if (testMode === "aangekomen") url = PROGRESS_AFBEELDINGEN.arrived;
    else if (testMode !== "standaard") {
      console.log("Onbekende TEST_MODUS: " + testMode);
      mode = "standaard";
    }
  } else {
    if (bestemmingBereikt(remaining)) {
      url = PROGRESS_AFBEELDINGEN.arrived;
      mode = "aangekomen";
    } else if (progress >= 90) {
      url = PROGRESS_AFBEELDINGEN.almost;
      mode = "bijna";
    } else if (progress >= 49 && progress <= 56) {
      url = PROGRESS_AFBEELDINGEN.halfway;
      mode = "halverwege";
    }
  }

  if (url) await laadAchtergrond(widget, url, "Achtergrondmodus " + mode);
  return mode;
}

function volgendeVerversing(date) {
  if (isKerstmodus(date)) {
    const nextInterval =
      Math.floor(date.getTime() / KERST_WISSEL_INTERVAL_MS) + 1;

    return new Date(nextInterval * KERST_WISSEL_INTERVAL_MS);
  }

  return new Date(date.getTime() + 30 * 60 * 1000);
}

// ==================================================
// HULPFUNCTIES
// ==================================================

function addIndentedText(parent, text) {
  const row = parent.addStack();
  row.layoutHorizontally();
  row.addSpacer(TEXT_INDENT);
  return row.addText(text);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function radians(deg) {
  return deg * Math.PI / 180;
}

function degrees(rad) {
  return rad * 180 / Math.PI;
}

function angleDifference(a, b) {
  return Math.abs(((a - b + 540) % 360) - 180);
}

function fmtDateShort(date) {
  return date.toLocaleDateString("nl-NL", {
    day: "numeric",
    month: "short"
  });
}

function fmtTime(date) {
  return date.toLocaleTimeString("nl-NL", {
    hour: "2-digit",
    minute: "2-digit"
  });
}

// ==================================================
// LOKALE CACHE
// ==================================================

const cacheFM = FileManager.local();

const CACHE_DIR = cacheFM.joinPath(
  cacheFM.documentsDirectory(),
  "maui-cache"
);

function ensureCacheDir() {
  try {
    if (!cacheFM.fileExists(CACHE_DIR)) {
      cacheFM.createDirectory(CACHE_DIR, true);
    }
  } catch (e) {
    console.log("Cachemap: " + e);
  }
}

function cachePath(name) {
  return cacheFM.joinPath(CACHE_DIR, name);
}

function writeCacheText(name, text) {
  try {
    ensureCacheDir();
    cacheFM.writeString(cachePath(name), text);
  } catch (e) {
    console.log("Cache schrijven: " + e);
  }
}

function readCacheText(name) {
  try {
    const path = cachePath(name);

    if (cacheFM.fileExists(path)) {
      return cacheFM.readString(path);
    }
  } catch (e) {
    console.log("Cache lezen: " + e);
  }

  return null;
}

// ==================================================
// DATUMVERWERKING OPEN-METEO
// ==================================================

function parseForecastTime(value) {
  if (!value) return NaN;

  const raw = String(value);

  const iso = (
    raw.endsWith("Z") ||
    /[+-]\d{2}:\d{2}$/.test(raw)
  ) ? raw : raw + "Z";

  return new Date(iso).getTime();
}

// ==================================================
// DATA OPHALEN
// ==================================================

async function getJSON(url) {
  const req = new Request(
    url + (url.includes("?") ? "&" : "?") + "t=" + Date.now()
  );

  req.timeoutInterval = 15;
  return await req.loadJSON();
}

async function getText(url) {
  const req = new Request(url);
  req.timeoutInterval = 15;
  return await req.loadString();
}

async function getMauiData() {
  try {
    const data = await getJSON(NU_URL);
    writeCacheText("nu.json", JSON.stringify(data));
    return data;
  } catch (e) {
    console.log("Maui API: " + e);

    const old = readCacheText("nu.json");

    if (old) {
      try {
        console.log("Maui API: gecachete versie gebruikt");
        return JSON.parse(old);
      } catch (e2) {
        console.log("Maui API cache: " + e2);
      }
    }

    return {};
  }
}

function validPosition(lat, lon) {
  return Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180;
}

// ==================================================
// GARMIN KML VERWERKEN
// ==================================================

function xmlValue(xml, tag) {
  const re = new RegExp(
    "<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + tag + ">",
    "i"
  );

  const match = xml.match(re);
  return match ? match[1].trim() : "";
}

function garminData(block, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const re = new RegExp(
    '<Data\\s+name="' + escaped +
    '"[^>]*>[\\s\\S]*?<value>([\\s\\S]*?)</value>[\\s\\S]*?</Data>',
    "i"
  );

  const match = block.match(re);
  return match ? match[1].trim() : "";
}

function parseCoordinates(text) {
  const result = [];
  if (!text) return result;

  const tuples = text.trim().split(/\s+/);

  for (const tuple of tuples) {
    const values = tuple.split(",");

    if (values.length < 2) continue;

    const lon = Number(values[0]);
    const lat = Number(values[1]);

    if (validPosition(lat, lon)) {
      result.push([null, lat, lon]);
    }
  }

  return result;
}

function removeDuplicateTrackPoints(track) {
  const result = [];

  for (const p of track) {
    if (!p || !validPosition(p[1], p[2])) continue;

    const previous = result[result.length - 1];

    if (
      previous &&
      Math.abs(previous[1] - p[1]) < 0.000001 &&
      Math.abs(previous[2] - p[2]) < 0.000001
    ) {
      continue;
    }

    result.push(p);
  }

  return result;
}

function orientTrackFromMindelo(track) {
  if (track.length < 2) return track;

  const first = {
    lat: track[0][1],
    lon: track[0][2]
  };

  const last = {
    lat: track[track.length - 1][1],
    lon: track[track.length - 1][2]
  };

  const firstDistance = distanceNM(START, first);
  const lastDistance = distanceNM(START, last);

  if (lastDistance < firstDistance) {
    return track.slice().reverse();
  }

  return track;
}

function parseGarminKML(xml) {
  if (!xml || typeof xml !== "string") {
    throw new Error("Garmin heeft geen KML-gegevens teruggegeven");
  }

  let positions = [];
  let lineTrack = [];

  const lineMatches = [
    ...xml.matchAll(
      /<LineString\b[^>]*>([\s\S]*?)<\/LineString>/gi
    )
  ];

  for (const lineMatch of lineMatches) {
    const lineBlock = lineMatch[1];

    const coordinateMatch = lineBlock.match(
      /<coordinates\b[^>]*>([\s\S]*?)<\/coordinates>/i
    );

    if (!coordinateMatch) continue;

    const parsed = parseCoordinates(coordinateMatch[1]);

    if (parsed.length > lineTrack.length) {
      lineTrack = parsed;
    }
  }

  const placemarks =
    xml.match(/<Placemark\b[^>]*>[\s\S]*?<\/Placemark>/gi) || [];

  for (const block of placemarks) {
    const pointMatch = block.match(
      /<Point\b[^>]*>[\s\S]*?<coordinates\b[^>]*>([\s\S]*?)<\/coordinates>[\s\S]*?<\/Point>/i
    );

    if (!pointMatch) continue;

    const coords = parseCoordinates(pointMatch[1]);
    if (!coords.length) continue;

    const timestamp = xmlValue(
      xmlValue(block, "TimeStamp"),
      "when"
    );

    const date = timestamp
      ? new Date(timestamp).getTime() / 1000
      : null;

    const lat = coords[0][1];
    const lon = coords[0][2];

    const velocity = garminData(block, "Velocity");
    const course = garminData(block, "Course");
    const gpsFix = garminData(block, "Valid GPS Fix");

    positions.push({
      lat,
      lon,
      timestamp: date,
      velocity: parseFloat(velocity),
      course: parseFloat(course),
      gpsFix: gpsFix.toLowerCase() === "true"
    });
  }

  if (!positions.length) {
    throw new Error("Geen GPS-positie gevonden in Garmin KML");
  }

  positions.sort((a, b) => {
    return (b.timestamp || 0) - (a.timestamp || 0);
  });

  const fixed = positions.filter(
    p => p.gpsFix && validPosition(p.lat, p.lon)
  );

  if (!fixed.length) {
    throw new Error("Garmin heeft geen geldige GPS-fix");
  }

  const boat = fixed[0];

  let track;

  if (lineTrack.length >= 2) {
    track = lineTrack.slice();
    console.log("Garmin-bron: LineString");
  } else {
    track = positions
      .filter(p => Number.isFinite(p.timestamp))
      .sort((a, b) => a.timestamp - b.timestamp)
      .map(p => [
        p.timestamp,
        p.lat,
        p.lon
      ]);

    console.log("Garmin-bron: losse Point-elementen");
  }

  track = removeDuplicateTrackPoints(track);
  track = orientTrackFromMindelo(track);

  if (!track.length) {
    throw new Error("Garmin-track bevat geen bruikbare punten");
  }

  console.log("Garmin LineString-punten: " + lineTrack.length);
  console.log("Garmin losse GPS-punten: " + positions.length);
  console.log("Garmin trackrichting: Mindelo naar actuele positie");

  return {
    boat,
    track,
    positions,
    lineTrackCount: lineTrack.length,
    pointCount: positions.length
  };
}

// ==================================================
// AFSTANDEN
// ==================================================

function distanceNM(a, b) {
  const R = 3440.065;

  const dLat = radians(b.lat - a.lat);
  const dLon = radians(b.lon - a.lon);

  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(a.lat)) *
    Math.cos(radians(b.lat)) *
    Math.sin(dLon / 2) ** 2;

  return 2 * R * Math.asin(Math.sqrt(x));
}

function trackDistance(points) {
  let total = 0;

  for (let i = 1; i < points.length; i++) {
    total += distanceNM(
      {lat: points[i-1][1], lon: points[i-1][2]},
      {lat: points[i][1], lon: points[i][2]}
    );
  }

  return total;
}

function fmt(n, decimals=0) {
  return Number(n).toLocaleString("nl-NL", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
}

function recentAverageSpeed(positions, hours) {
  const departureTS = DEPARTURE.getTime() / 1000;

  const pts = positions
    .filter(p =>
      p.gpsFix &&
      Number.isFinite(p.timestamp) &&
      p.timestamp >= departureTS &&
      validPosition(p.lat, p.lon)
    )
    .sort((a, b) => a.timestamp - b.timestamp);

  if (pts.length < 2) return null;

  const newest = pts[pts.length - 1].timestamp;

  const recent = pts.filter(
    p => p.timestamp >= newest - hours * 3600
  );

  if (recent.length < 2) return null;

  let distance = 0;

  for (let i = 1; i < recent.length; i++) {
    distance += distanceNM(recent[i-1], recent[i]);
  }

  const spanHours =
    (recent[recent.length - 1].timestamp - recent[0].timestamp) /
    3600;

  if (spanHours < 1) return null;

  return distance / spanHours;
}

// ==================================================
// ROUTE EN KOERS
// ==================================================

function bearingBetween(a, b) {
  const lat1 = radians(a.lat);
  const lat2 = radians(b.lat);
  const dLon = radians(b.lon - a.lon);

  const y = Math.sin(dLon) * Math.cos(lat2);

  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);

  return (degrees(Math.atan2(y, x)) + 360) % 360;
}

function interpolatePosition(a, b, fraction) {
  return {
    lat: a.lat + (b.lat - a.lat) * fraction,
    lon: a.lon + (b.lon - a.lon) * fraction
  };
}

function makeWeatherRoute(current) {
  const points = [];

  for (let i = 0; i < WEATHER_ROUTE_POINTS; i++) {
    const fraction = i / (WEATHER_ROUTE_POINTS - 1);

    points.push(
      interpolatePosition(current, DEST, fraction)
    );
  }

  return points;
}

// ==================================================
// BAVARIA 38 CRUISER - BENADEREND POLAR MODEL
// ==================================================

const POLAR_WIND = [6, 8, 10, 12, 16, 20, 25];

const POLAR_ROWS = [
  {angle: 35,  speeds: [2.0, 2.7, 3.3, 3.8, 4.4, 4.8, 5.0]},
  {angle: 45,  speeds: [2.5, 3.2, 3.9, 4.5, 5.2, 5.6, 5.8]},
  {angle: 60,  speeds: [2.9, 3.7, 4.5, 5.0, 5.8, 6.2, 6.4]},
  {angle: 90,  speeds: [3.2, 4.1, 4.9, 5.5, 6.2, 6.6, 6.8]},
  {angle: 120, speeds: [3.0, 3.9, 4.7, 5.2, 5.9, 6.3, 6.5]},
  {angle: 150, speeds: [2.7, 3.5, 4.2, 4.7, 5.3, 5.7, 5.9]},
  {angle: 180, speeds: [2.5, 3.2, 3.9, 4.3, 4.9, 5.2, 5.4]}
];

function interpolateArray(x, xs, ys) {
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];

  for (let i = 0; i < xs.length - 1; i++) {
    if (x >= xs[i] && x <= xs[i+1]) {
      const f = (x - xs[i]) / (xs[i+1] - xs[i]);
      return ys[i] + (ys[i+1] - ys[i]) * f;
    }
  }

  return ys[ys.length - 1];
}

function polarSpeed(windKn, twa) {
  if (!Number.isFinite(windKn) || windKn < 2) {
    return 0.5;
  }

  const angle = clamp(twa, 35, 180);

  let lower = POLAR_ROWS[0];
  let upper = POLAR_ROWS[POLAR_ROWS.length - 1];

  for (let i = 0; i < POLAR_ROWS.length - 1; i++) {
    if (
      angle >= POLAR_ROWS[i].angle &&
      angle <= POLAR_ROWS[i+1].angle
    ) {
      lower = POLAR_ROWS[i];
      upper = POLAR_ROWS[i+1];
      break;
    }
  }

  const lowerSpeed = interpolateArray(
    windKn,
    POLAR_WIND,
    lower.speeds
  );

  const upperSpeed = interpolateArray(
    windKn,
    POLAR_WIND,
    upper.speeds
  );

  const angleFraction =
    upper.angle === lower.angle
      ? 0
      : (angle - lower.angle) /
        (upper.angle - lower.angle);

  const result =
    lowerSpeed +
    (upperSpeed - lowerSpeed) * angleFraction;

  return clamp(result, 0.5, 7.5);
}

// ==================================================
// OPEN-METEO WEERGEGEVENS
// ==================================================

function normalizeMultiResponse(response) {
  if (Array.isArray(response)) return response;
  return [response];
}

async function getWeatherAlongRoute(points) {
  const latitudes = points.map(p => p.lat.toFixed(4)).join(",");
  const longitudes = points.map(p => p.lon.toFixed(4)).join(",");

  const weatherParameters =
    "hourly=wind_speed_10m,wind_direction_10m" +
    "&wind_speed_unit=kn" +
    "&forecast_days=" + WEATHER_FORECAST_DAYS +
    "&timezone=GMT";

  const marineParameters =
    "hourly=ocean_current_velocity,ocean_current_direction" +
    "&forecast_days=" + WEATHER_FORECAST_DAYS +
    "&timezone=GMT" +
    "&cell_selection=sea";

  const weatherURL =
    WEATHER_URL +
    "?latitude=" + encodeURIComponent(latitudes) +
    "&longitude=" + encodeURIComponent(longitudes) +
    "&" + weatherParameters;

  const marineURL =
    MARINE_URL +
    "?latitude=" + encodeURIComponent(latitudes) +
    "&longitude=" + encodeURIComponent(longitudes) +
    "&" + marineParameters;

  const [weatherResult, marineResult] = await Promise.all([
    getJSON(weatherURL),
    getJSON(marineURL)
  ]);

  if (weatherResult?.error) {
    throw new Error(
      "Open-Meteo wind: " +
      (weatherResult.reason || "API-fout")
    );
  }

  if (marineResult?.error) {
    throw new Error(
      "Open-Meteo stroming: " +
      (marineResult.reason || "API-fout")
    );
  }

  const weatherLocations = normalizeMultiResponse(weatherResult);
  const marineLocations = normalizeMultiResponse(marineResult);

  if (weatherLocations.length !== points.length) {
    throw new Error("Onvolledige windverwachting");
  }

  if (marineLocations.length !== points.length) {
    throw new Error("Onvolledige stromingsverwachting");
  }

  const result = [];

  for (let i = 0; i < points.length; i++) {
    const w = weatherLocations[i]?.hourly;
    const m = marineLocations[i]?.hourly;

    if (!w?.time || !m?.time) {
      throw new Error(
        "Weerdata ontbreekt voor routepunt " + (i + 1)
      );
    }

    result.push({
      time: w.time,
      windSpeed: w.wind_speed_10m,
      windDirection: w.wind_direction_10m,
      currentSpeed: m.ocean_current_velocity,
      currentDirection: m.ocean_current_direction
    });
  }

  return result;
}

// ==================================================
// WEERWAARDEN OP TIJDSTIP
// ==================================================

function nearestHourlyIndex(times, timestamp) {
  if (!Array.isArray(times) || !times.length) return -1;

  let bestIndex = -1;
  let bestDifference = Infinity;

  for (let i = 0; i < times.length; i++) {
    const time = parseForecastTime(times[i]);

    if (!Number.isFinite(time)) continue;

    const difference = Math.abs(time - timestamp);

    if (difference < bestDifference) {
      bestDifference = difference;
      bestIndex = i;
    }
  }

  return bestDifference <= 90 * 60 * 1000
    ? bestIndex
    : -1;
}

function weatherAt(routeWeather, routeIndex, timestamp) {
  const location = routeWeather[routeIndex];

  if (!location) return null;

  const index = nearestHourlyIndex(location.time, timestamp);

  if (index < 0) return null;

  const wind = Number(location.windSpeed[index]);
  const windDirection = Number(location.windDirection[index]);
  const current = Number(location.currentSpeed[index]);
  const currentDirection = Number(location.currentDirection[index]);

  if (
    !Number.isFinite(wind) ||
    !Number.isFinite(windDirection) ||
    !Number.isFinite(current) ||
    !Number.isFinite(currentDirection)
  ) {
    return null;
  }

  return {
    wind,
    windDirection,
    current,
    currentDirection
  };
}

// ==================================================
// STROMING ALS SNELHEIDSCOMPONENT
// ==================================================

function currentAlongCourse(currentKn, currentDirection, course) {
  const angle = radians(
    angleDifference(currentDirection, course)
  );

  return currentKn * Math.cos(angle);
}

// ==================================================
// WEER-ETA
// ==================================================

async function calculateWeatherETA(
  current,
  destination,
  gpsSpeed,
  calibrationSpeed,
  now
) {
  try {
    const routePoints = makeWeatherRoute(current);
    const routeWeather = await getWeatherAlongRoute(routePoints);

    const firstTimes = routeWeather[0].time;

    if (!firstTimes || !firstTimes.length) {
      throw new Error("Geen uurlijkse weersverwachting");
    }

    const forecastStart = parseForecastTime(firstTimes[0]);
    const forecastEnd = parseForecastTime(
      firstTimes[firstTimes.length - 1]
    );

    if (
      !Number.isFinite(forecastStart) ||
      !Number.isFinite(forecastEnd)
    ) {
      throw new Error("Ongeldig tijdformaat weersverwachting");
    }

    if (
      now < forecastStart - 90 * 60 * 1000 ||
      now > forecastEnd
    ) {
      throw new Error("Huidige tijd buiten weersverwachting");
    }

    const initialCourse = bearingBetween(current, destination);

    const initialWeather = weatherAt(
      routeWeather,
      0,
      now
    );

    if (!initialWeather) {
      throw new Error("Geen actuele wind- of stromingsdata");
    }

    const initialCurrentKn =
      initialWeather.current * KMH_TO_KN;

    const initialCurrentAlong = currentAlongCourse(
      initialCurrentKn,
      initialWeather.currentDirection,
      initialCourse
    );

    const calSpeed = calibrationSpeed > 0.5
      ? calibrationSpeed
      : gpsSpeed;

    const estimatedSTW = Math.max(
      0.5,
      calSpeed - initialCurrentAlong
    );

    const initialTWA = angleDifference(
      initialCourse,
      initialWeather.windDirection
    );

    const basePolarSpeed = polarSpeed(
      initialWeather.wind,
      initialTWA
    );

    const calibration = calSpeed > 0.5
      ? clamp(estimatedSTW / basePolarSpeed, 0.65, 1.35)
      : 1;

    const totalRemaining = distanceNM(
      current,
      destination
    );

    if (totalRemaining <= 0.1) {
      return {
        date: new Date(now),
        days: 0,
        averageSpeed: 0,
        extrapolated: false,
        weatherDays: 0,
        extrapolationDays: 0
      };
    }

    let travelled = 0;
    let elapsedHours = 0;
    let simulatedTime = now;

    const maxHours = WEATHER_FORECAST_DAYS * 24;
    let forecastFinished = false;

    while (elapsedHours < maxHours) {
      const fraction = clamp(
        travelled / totalRemaining,
        0,
        0.999
      );

      const routeIndex = Math.min(
        routePoints.length - 1,
        Math.round(fraction * (routePoints.length - 1))
      );

      const position = interpolatePosition(
        current,
        destination,
        fraction
      );

      const course = bearingBetween(
        position,
        destination
      );

      const conditions = weatherAt(
        routeWeather,
        routeIndex,
        simulatedTime
      );

      if (!conditions) {
        forecastFinished = true;
        break;
      }

      const twa = angleDifference(
        course,
        conditions.windDirection
      );

      const polar = polarSpeed(
        conditions.wind,
        twa
      );

      const boatThroughWater = clamp(
        polar * calibration,
        0.5,
        8.0
      );

      const currentKn =
        conditions.current * KMH_TO_KN;

      const currentAlong = currentAlongCourse(
        currentKn,
        conditions.currentDirection,
        course
      );

      const speedOverGround = Math.max(
        0.3,
        boatThroughWater + currentAlong
      );

      const distanceThisHour =
        speedOverGround * WEATHER_STEP_HOURS;

      const left = totalRemaining - travelled;

      if (distanceThisHour >= left) {
        const fractionOfHour =
          left / distanceThisHour;

        elapsedHours +=
          fractionOfHour * WEATHER_STEP_HOURS;

        const arrival = new Date(
          now + elapsedHours * 3600000
        );

        return {
          date: arrival,
          days: elapsedHours / 24,
          averageSpeed: totalRemaining / elapsedHours,
          extrapolated: false,
          weatherDays: elapsedHours / 24,
          extrapolationDays: 0,
          calibration,
          forecastEnd
        };
      }

      travelled += distanceThisHour;
      elapsedHours += WEATHER_STEP_HOURS;
      simulatedTime += WEATHER_STEP_HOURS * 3600000;
    }

    const remainingDistance = Math.max(
      0,
      totalRemaining - travelled
    );

    const averageWeatherSpeed = elapsedHours > 0.1
      ? travelled / elapsedHours
      : 0;

    const fallbackSpeed = calSpeed > 0.5
      ? calSpeed
      : 0;

    const extrapolationSpeed =
      averageWeatherSpeed > 0.5
        ? averageWeatherSpeed
        : fallbackSpeed;

    if (extrapolationSpeed <= 0) {
      throw new Error(
        "Geen snelheid beschikbaar voor resterende afstand"
      );
    }

    const extrapolationHours =
      remainingDistance / extrapolationSpeed;

    const totalHours =
      elapsedHours + extrapolationHours;

    const arrival = new Date(
      now + totalHours * 3600000
    );

    return {
      date: arrival,
      days: totalHours / 24,
      averageSpeed: totalRemaining / totalHours,
      extrapolated: remainingDistance > 0.1,
      weatherDays: elapsedHours / 24,
      extrapolationDays: extrapolationHours / 24,
      extrapolationSpeed,
      forecastFinished,
      forecastEnd,
      calibration
    };

  } catch (e) {
    console.log("Weer-ETA: " + e);

    return {
      date: null,
      days: null,
      error: String(e)
    };
  }
}

// ==================================================
// KAARTFUNCTIES
// ==================================================

function worldPixel(lat, lon, zoom) {
  const n = Math.pow(2, zoom);

  const x = (lon + 180) / 360 * n * TILE;
  const latRad = radians(lat);

  const y =
    (1 - Math.log(
      Math.tan(latRad) + 1 / Math.cos(latRad)
    ) / Math.PI) / 2 * n * TILE;

  return {x, y};
}

function drawLine(ctx, points, color, width) {
  if (points.length < 2) return;

  const path = new Path();
  path.move(points[0]);

  for (let i = 1; i < points.length; i++) {
    path.addLine(points[i]);
  }

  ctx.addPath(path);
  ctx.setStrokeColor(color);
  ctx.setLineWidth(width);
  ctx.strokePath();
}

function drawDashedLine(ctx, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.sqrt(dx*dx + dy*dy);
  const pieces = Math.max(1, Math.ceil(length / 14));

  for (let i = 0; i < pieces; i += 2) {
    const t1 = i / pieces;
    const t2 = Math.min((i+1) / pieces, 1);

    drawLine(ctx, [
      new Point(a.x + dx*t1, a.y + dy*t1),
      new Point(a.x + dx*t2, a.y + dy*t2)
    ], C.white, 2);
  }
}

function circle(ctx, p, radius, fill, border) {
  const r = new Rect(
    p.x-radius, p.y-radius,
    radius*2, radius*2
  );

  ctx.setFillColor(fill);
  ctx.fillEllipse(r);

  if (border) {
    ctx.setStrokeColor(border);
    ctx.setLineWidth(3);
    ctx.strokeEllipse(r);
  }
}

function addLabel(ctx, text, x, y, width) {
  ctx.setFont(Font.boldSystemFont(12));
  ctx.setTextColor(Color.white());
  ctx.drawTextInRect(
    text,
    new Rect(x, y, width, 18)
  );
}

async function loadTile(zoom, x, y) {
  const path = cachePath("tile_" + zoom + "_" + x + "_" + y + ".png");

  try {
    if (cacheFM.fileExists(path)) {
      const cached = cacheFM.readImage(path);
      if (cached) return cached;
    }
  } catch (e) {
    console.log("Tegelcache lezen: " + e);
  }

  const req = new Request(
    `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`
  );

  req.timeoutInterval = 8;

  req.headers = {
    "User-Agent": "MauiScriptableWidget/2.16"
  };

  const img = await req.loadImage();

  try {
    ensureCacheDir();
    cacheFM.writeImage(path, img);
  } catch (e) {
    console.log("Tegelcache schrijven: " + e);
  }

  return img;
}

// ==================================================
// TRACK CORRIGEREN
// ==================================================

function prepareTrack(allTrack, boat, started) {
  if (!started || !allTrack.length) {
    return [];
  }

  const departureTS = DEPARTURE.getTime() / 1000;

  const timed = allTrack.filter(p =>
    Number.isFinite(p[0]) &&
    p[0] >= departureTS
  );

  let track = [];

  if (timed.length >= 2) {
    track = timed.slice().sort((a, b) => a[0] - b[0]);
  } else {
    let candidates = allTrack.slice();

    candidates = orientTrackFromMindelo(candidates);

    let closestIndex = 0;
    let closestDistance = Infinity;

    for (let i = 0; i < candidates.length; i++) {
      const d = distanceNM(
        START,
        {lat:candidates[i][1], lon:candidates[i][2]}
      );

      if (d < closestDistance) {
        closestDistance = d;
        closestIndex = i;
      }
    }

    track = candidates.slice(closestIndex);
  }

  track = removeDuplicateTrackPoints(track);

  if (track.length > 0) {
    const lastPoint = track[track.length - 1];

    const gap = distanceNM(
      {lat:lastPoint[1], lon:lastPoint[2]},
      {lat:boat.lat, lon:boat.lon}
    );

    if (gap > 0.05) {
      track.push([
        boat.timestamp,
        boat.lat,
        boat.lon
      ]);
    }
  }

  return track;
}

// ==================================================
// KAART MAKEN
// ==================================================

async function makeMap(track, boat, ais) {
  const ctx = new DrawContext();

  ctx.size = new Size(MAP_W, MAP_H);
  ctx.opaque = true;
  ctx.respectScreenScale = false;

  ctx.setFillColor(new Color("#C7D6D9"));
  ctx.fillRect(new Rect(0, 0, MAP_W, MAP_H));

  const locations = [
    START,
    DEST,
    {lat:boat.lat, lon:boat.lon},
    ...track.map(p => ({
      lat:p[1],
      lon:p[2]
    }))
  ];

  let zoom = 3;

  for (let z = 2; z <= 10; z++) {
    const pts = locations.map(p =>
      worldPixel(p.lat, p.lon, z)
    );

    const xs = pts.map(p => p.x);
    const ys = pts.map(p => p.y);

    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanY = Math.max(...ys) - Math.min(...ys);

    if (
      spanX < MAP_W * 0.98 &&
      spanY < MAP_H * 0.95
    ) {
      zoom = z;
    }
  }

  const world = locations.map(p =>
    worldPixel(p.lat, p.lon, zoom)
  );

  const centerX =
    (Math.min(...world.map(p=>p.x)) +
     Math.max(...world.map(p=>p.x))) / 2;

  const centerY =
    (Math.min(...world.map(p=>p.y)) +
     Math.max(...world.map(p=>p.y))) / 2;

  const MAP_ZOOM_FACTOR = 1.12;

  const cropW = MAP_W / MAP_ZOOM_FACTOR;
  const cropH = MAP_H / MAP_ZOOM_FACTOR;

  const cropX = centerX - cropW / 2;
  const cropY = centerY - cropH / 2;

  const minTX = Math.floor(cropX / TILE);
  const maxTX = Math.floor((cropX + cropW) / TILE);

  const minTY = Math.floor(cropY / TILE);
  const maxTY = Math.floor((cropY + cropH) / TILE);

  const n = Math.pow(2, zoom);
  const jobs = [];

  for (let tx = minTX; tx <= maxTX; tx++) {
    for (let ty = minTY; ty <= maxTY; ty++) {
      if (ty < 0 || ty >= n) continue;

      const wrappedX = ((tx % n) + n) % n;

      jobs.push(
        loadTile(zoom, wrappedX, ty)
          .then(img => ({tx, ty, img}))
          .catch(e => {
            console.log("Kaarttegel: " + e);
            return null;
          })
      );
    }
  }

  const tiles = await Promise.all(jobs);

  for (const tile of tiles) {
    if (!tile) continue;

    ctx.drawImageInRect(
      tile.img,
      new Rect(
        (tile.tx * TILE - cropX) * MAP_ZOOM_FACTOR,
        (tile.ty * TILE - cropY) * MAP_ZOOM_FACTOR,
        TILE * MAP_ZOOM_FACTOR,
        TILE * MAP_ZOOM_FACTOR
      )
    );
  }

  function mapPointZoomed(lat, lon) {
    const p = worldPixel(lat, lon, zoom);

    return new Point(
      (p.x - cropX) * MAP_ZOOM_FACTOR,
      (p.y - cropY) * MAP_ZOOM_FACTOR
    );
  }

  const trackPixels = track.map(p =>
    mapPointZoomed(p[1], p[2])
  );

  if (trackPixels.length >= 2) {
    drawLine(ctx, trackPixels, C.blue, 4);
  }

  const current = mapPointZoomed(
    boat.lat,
    boat.lon
  );

  const destination = mapPointZoomed(
    DEST.lat,
    DEST.lon
  );

  const start = mapPointZoomed(
    START.lat,
    START.lon
  );

  drawDashedLine(ctx, current, destination);

  circle(ctx, start, 6, C.green, C.white);

  addLabel(
    ctx,
    "MINDELO",
    start.x + 10,
    start.y - 10,
    75
  );

  for (const ship of ais) {
    if (!validPosition(ship.lat, ship.lon)) continue;

    const p = mapPointZoomed(
      ship.lat,
      ship.lon
    );

    if (
      p.x < 0 || p.x > MAP_W ||
      p.y < 0 || p.y > MAP_H
    ) continue;

    circle(ctx, p, 4, C.grey, C.white);
  }

  circle(ctx, destination, 7, C.red, C.white);

  addLabel(
    ctx,
    "BARBADOS",
    destination.x - 95,
    destination.y - 10,
    90
  );

  circle(ctx, current, 12, C.yellow, C.blue);

  addLabel(
    ctx,
    "MAUI",
    current.x - 20,
    current.y - 30,
    55
  );

  ctx.setFont(Font.systemFont(9));
  ctx.setTextColor(Color.white());

  ctx.drawText(
    "© OpenStreetMap contributors",
    new Point(8, MAP_H-17)
  );

  return ctx.getImage();
}

// ==================================================
// WIDGET
// ==================================================

async function main() {
  const widget = new ListWidget();

  const nu = new Date();
  const kerst = TEST_MODUS === "kerst" || (TEST_MODUS === "uit" && isKerstmodus(nu));

  // Standaardachtergrond instellen. Tijdens kerst direct de juiste
  // afbeelding laden; de overige modi worden bepaald zodra GPS bekend is.
  widget.backgroundColor = C.bg;

  if (kerst) {
    await stelAchtergrondIn(widget, nu, 0, Infinity);
  }

  widget.setPadding(
    WIDGET_PAD_TOP,
    WIDGET_PAD_SIDE,
    WIDGET_PAD_BOTTOM,
    WIDGET_PAD_SIDE
  );

  widget.spacing = 4;

  try {
    const dataPromise = getMauiData();

    let garmin;
    let fromCache = false;

    try {
      const kml = await getText(GARMIN_URL);
      garmin = parseGarminKML(kml);
      writeCacheText("garmin.kml", kml);
    } catch (e) {
      console.log("Garmin: " + e);

      const old = readCacheText("garmin.kml");

      if (!old) throw e;

      garmin = parseGarminKML(old);
      fromCache = true;
      console.log("Garmin: gecachete versie gebruikt");
    }

    const data = await dataPromise;

    const boat = garmin.boat;
    const allTrack = garmin.track;

    const started = Date.now() >= DEPARTURE.getTime();

    const track = prepareTrack(
      allTrack,
      boat,
      started
    );

    console.log("Garmin trackpunten: " + allTrack.length);
    console.log("Track na selectie: " + track.length);

    const current = {
      lat: boat.lat,
      lon: boat.lon
    };

    let sailed = 0;

    if (started) {
      if (track.length >= 2) {
        sailed = trackDistance(track);

        const first = {
          lat: track[0][1],
          lon: track[0][2]
        };

        const gap = distanceNM(START, first);

        if (gap < 30) {
          sailed += gap;
        }
      }

      if (track.length < 2 || sailed < 0.1) {
        sailed = distanceNM(START, current);
      }
    }

    const remaining = distanceNM(current, DEST);
    const totalRouteDistance = distanceNM(START, DEST);

    const progress = started && totalRouteDistance > 0
      ? clamp(
          (totalRouteDistance - remaining) /
          totalRouteDistance * 100,
          0,
          100
        )
      : 0;

    // Alleen de achtergrond verandert; alle widgetinhoud blijft gelijk.
    // Kerst is al ingesteld en heeft altijd voorrang.
    if (kerst) {
      // Bij echte automatische kerstmodus aankomst blijven registreren.
      if (TEST_MODUS === "uit") bestemmingBereikt(remaining);
    } else {
      await stelAchtergrondIn(widget, nu, progress, remaining, TEST_MODUS);
    }

    const speedKmh = Number(boat.velocity) || 0;
    const speed = speedKmh / 1.852;

    const course = Number(boat.course) || 0;

    const wind = Number(data.boat?.aws_kn) || 0;
    const soc = Number(data.reading?.soc) || 0;
    const solar = Number(data.total_solar_w) || 0;

    const elapsedHours = Math.max(
      0,
      (Date.now() - DEPARTURE.getTime()) / 3600000
    );

    const avgNM = elapsedHours > 0
      ? (totalRouteDistance - remaining) / elapsedHours * 24
      : 0;

    const distanceEtaDays = avgNM > 0
      ? remaining / avgNM
      : null;

    const distanceEtaDate = distanceEtaDays !== null
      ? new Date(
          Date.now() + distanceEtaDays * 24 * 60 * 60 * 1000
        )
      : null;

    const etaDays = speed > 0
      ? remaining / speed / 24
      : null;

    const etaDate = etaDays !== null
      ? new Date(
          Date.now() + etaDays * 24 * 60 * 60 * 1000
        )
      : null;

    const totalDays = etaDate
      ? (etaDate.getTime() - DEPARTURE.getTime()) /
        (24 * 60 * 60 * 1000)
      : null;

    const etaHeaderText = etaDate
      ? fmt(totalDays, 1) + " DAGEN  ·  ETA " +
        etaDate.toLocaleString("nl-NL", {
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit"
        }).toUpperCase()
      : "ETA ONBEKEND";

    let weatherETA = {
      date: null,
      days: null,
      error: "Weerberekening niet uitgevoerd"
    };

    if (started && remaining > 1) {
      const calibrationSpeed = recentAverageSpeed(
        garmin.positions,
        CALIBRATION_HOURS
      );

      console.log(
        "Kalibratiesnelheid: " +
        (calibrationSpeed === null
          ? "niet beschikbaar"
          : fmt(calibrationSpeed, 2) + " kn")
      );

      weatherETA = await calculateWeatherETA(
        current,
        DEST,
        speed,
        calibrationSpeed,
        Date.now()
      );
    }

    const ais = Array.isArray(data.ais)
      ? data.ais
      : [];

    const lastSeen = boat.timestamp
      ? new Date(boat.timestamp * 1000)
      : null;

    // ------------------------------------------------
    // TITEL EN ETA-HEADER
    // ------------------------------------------------

    const header = widget.addStack();
    header.layoutHorizontally();
    header.bottomAlignContent();
    header.addSpacer(TEXT_INDENT);

    if (kerst) {
      const letters = [
        {letter: "M", color: C.red},
        {letter: "A", color: C.green},
        {letter: "U", color: C.red},
        {letter: "I", color: C.green}
      ];

      for (const item of letters) {
        const letter = header.addText(item.letter);
        letter.font = Font.boldSystemFont(21);
        letter.textColor = item.color;
      }

    } else {
      const title = header.addText("MAUI");
      title.font = Font.boldSystemFont(21);
      title.textColor = C.yellow;
    }

    header.addSpacer();

    const status = header.addText(etaHeaderText);
    status.font = Font.boldSystemFont(9);
    status.textColor = C.yellow;
    status.rightAlignText();

    header.addSpacer(TEXT_INDENT);

    // ------------------------------------------------
    // KAART
    // ------------------------------------------------

    const map = await makeMap(track, boat, ais);

    const mapRow = widget.addStack();
    mapRow.layoutHorizontally();
    mapRow.size = new Size(0, MAP_DISPLAY_H);

    const mapImage = mapRow.addImage(map);
    mapImage.cornerRadius = 9;
    mapImage.clipsToBounds = true;
    mapImage.resizable = true;
    mapImage.applyFillingContentMode();

    // ------------------------------------------------
    // OVERSTEEK
    // ------------------------------------------------

    const heading = addIndentedText(
      widget,
      "ATLANTISCHE OVERSTEEK"
    );

    heading.font = Font.boldSystemFont(10);
    heading.textColor = C.muted;

    const percentage = addIndentedText(
      widget,
      fmt(progress, 1) + "% afgelegd"
    );

    percentage.font = Font.boldSystemFont(24);
    percentage.textColor = C.white;

    const barRow = widget.addStack();
    barRow.layoutHorizontally();
    barRow.size = new Size(0, 8);
    barRow.addSpacer(TEXT_INDENT);

    const fill = barRow.addStack();
    fill.size = new Size(
      Math.max(1, BAR_W * progress / 100),
      8
    );
    fill.backgroundColor = C.blue;
    fill.cornerRadius = 4;

    const trackBar = barRow.addStack();
    trackBar.layoutHorizontally();
    trackBar.size = new Size(0, 8);
    trackBar.backgroundColor = new Color("#35465B");
    trackBar.cornerRadius = 4;
    trackBar.addSpacer();

    barRow.addSpacer(TEXT_INDENT);

    // ------------------------------------------------
    // AFSTANDEN EN GEMIDDELDE
    // ------------------------------------------------

    const statsRow = widget.addStack();
    statsRow.layoutHorizontally();
    statsRow.addSpacer(TEXT_INDENT);

    const stats = statsRow.addStack();
    stats.layoutHorizontally();

    statsRow.addSpacer(TEXT_INDENT);

    function addStat(parent, value, label) {
      const col = parent.addStack();
      col.layoutVertically();

      const v = col.addText(value);
      v.font = Font.boldSystemFont(17);
      v.textColor = C.white;

      const l = col.addText(label);
      l.font = Font.systemFont(10);
      l.textColor = C.muted;
    }

    addStat(
      stats,
      fmt(remaining) + " NM",
      "NOG TE VAREN"
    );

    stats.addSpacer();

    addStat(
      stats,
      fmt(sailed) + " NM",
      "AFGELEGD"
    );

    stats.addSpacer();

    addStat(
      stats,
      fmt(avgNM, 1),
      "GEM. NM / 24 U"
    );

    // ------------------------------------------------
    // AFSTANDS-ETA
    // ------------------------------------------------

    const distanceEtaLine = addIndentedText(
      widget,

      !started
        ? "Afstands-ETA beschikbaar na vertrek"

        : distanceEtaDate === null
          ? "Afstands-ETA niet te berekenen (nog geen voortgang)"

          : "Afstands-ETA: " +
            fmt(distanceEtaDays, 1) +
            " dagen · " +
            fmtDateShort(distanceEtaDate) +
            " om " +
            fmtTime(distanceEtaDate)
    );

    distanceEtaLine.font = Font.systemFont(9);
    distanceEtaLine.textColor = C.green;
    distanceEtaLine.lineLimit = 2;

    // ------------------------------------------------
    // SNELHEIDS-ETA
    // ------------------------------------------------

    const speedEtaLine = addIndentedText(
      widget,

      !started
        ? "Snelheids-ETA beschikbaar na vertrek"

        : etaDate === null
          ? "Snelheids-ETA niet te berekenen (geen snelheid)"

          : "Snelheids-ETA: " +
            fmt(etaDays, 1) +
            " dagen · " +
            fmtDateShort(etaDate) +
            " om " +
            fmtTime(etaDate)
    );

    speedEtaLine.font = Font.systemFont(9);
    speedEtaLine.textColor = C.yellow;
    speedEtaLine.lineLimit = 2;

    // ------------------------------------------------
    // WEER-ETA
    // ------------------------------------------------

    let weatherText;
    let weatherNote = "";

    if (!started) {
      weatherText = "Weer-ETA beschikbaar na vertrek";

    } else if (weatherETA.date) {
      weatherText =
        "Weer-ETA: " +
        fmt(weatherETA.days, 1) +
        " dagen · " +
        fmtDateShort(weatherETA.date) +
        " om " +
        fmtTime(weatherETA.date);

      weatherNote = weatherETA.extrapolated
        ? "Rest van de route op gemiddelde snelheid"
        : "Volledig op weersverwachting";

    } else {
      const reason = String(
        weatherETA.error || "Onbekende fout"
      )
        .replace(/^Error:\s*/i, "")
        .replace(/\s+/g, " ")
        .trim();

      weatherText = "Weer-ETA niet beschikbaar";
      weatherNote = reason.slice(0, 90);
    }

    const weatherLine = addIndentedText(
      widget,
      weatherText
    );

    weatherLine.font = Font.systemFont(9);
    weatherLine.textColor = C.blue;
    weatherLine.lineLimit = 2;

    if (weatherNote) {
      const weatherNoteLine = addIndentedText(
        widget,
        weatherNote
      );

      weatherNoteLine.font = Font.systemFont(9);
      weatherNoteLine.textColor = C.blue;
      weatherNoteLine.lineLimit = 2;
    }

    // ------------------------------------------------
    // BOOTGEGEVENS
    // ------------------------------------------------

    const extra = addIndentedText(
      widget,

      `Snelheid ${fmt(speed,1)} kn  ·  Wind ${fmt(wind,1)} kn  ·  Accu ${fmt(soc)}%  ·  Zon ${fmt(solar)} W  ·  Koers ${fmt(course)}°`
    );

    extra.font = Font.systemFont(9);
    extra.textColor = C.muted;
    extra.lineLimit = 2;

    // ------------------------------------------------
    // LAATSTE UPDATE
    // ------------------------------------------------

    const updateText = lastSeen
      ? "Garmin update: " +
        lastSeen.toLocaleString("nl-NL", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit"
        })
      : "Garmin update onbekend";

    const last = widget.addStack();
    last.layoutHorizontally();
    last.addSpacer();

    const lastText = last.addText(
      updateText +
      (fromCache ? " (offline)" : "") +
      "  ·  AIS: " + ais.length +
      "  ·  Trackpunten: " + track.length
    );

    lastText.font = Font.italicSystemFont(8);
    lastText.textColor = C.muted;

    last.addSpacer();

  } catch(e) {
    const errorTitle = addIndentedText(
      widget,
      "MAUI"
    );

    errorTitle.font = Font.boldSystemFont(18);
    errorTitle.textColor = C.yellow;

    const errorMessage = addIndentedText(
      widget,
      "Gegevens niet beschikbaar: " + String(e)
    );

    errorMessage.font = Font.systemFont(10);
    errorMessage.textColor = C.red;

    console.log(e);
  }

  // ==================================================
  // VERVERSING
  // ==================================================

  widget.refreshAfterDate = volgendeVerversing(new Date());

  Script.setWidget(widget);
  Script.complete();
}

module.exports.main = main;
