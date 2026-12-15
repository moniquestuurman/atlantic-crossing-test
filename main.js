
// ==================================================
// MAUI - ATLANTIC CROSSING 2.13.4
// Scriptable widget voor iPhone en iPad
//
// GPS: Garmin MapShare
// Accu / actuele wind / solar / AIS: Maui API
// Weer-ETA: Open-Meteo wind + oceaanstroming
//
// Vertrek: 11 december 2026 om 14:00
// Route: Mindelo -> Barbados
// Boot: Bavaria 38 Cruiser
//
// Wijzigingen 2.12:
// - Weer-ETA krijgt geen maximumaantal tekstregels meer.
// - Percentage blijft gebaseerd op hemelsbrede afstand.
// - Afgelegde afstand en overige berekeningen ongewijzigd.
//
// Let op:
// Het Bavaria-snelheidsmodel is een benadering.
// Geen officieel polar diagram.
// Niet gebruiken als navigatie- of veiligheidsinformatie.
// ==================================================

const BASE = "https://pimstolk.github.io/maui.github.io/data/";

const NU_URL = BASE + "nu.json";
const GARMIN_URL =
  "https://share.garmin.com/Feed/Share/2EMP9EO68Q" +
  "?d1=2026-12-11T13:00:00Z";

const WEATHER_URL = "https://api.open-meteo.com/v1/forecast";
const MARINE_URL = "https://marine-api.open-meteo.com/v1/marine";

const DEPARTURE = new Date(2026, 11, 11, 14, 0, 0);

const START = {lat: 16.886, lon: -24.987};
const DEST = {lat: 13.097, lon: -59.617};

const MAP_W = 665;
const MAP_H = 270;
const TILE = 256;
const TEXT_INDENT = 12;

const WEATHER_FORECAST_DAYS = 16;
const WEATHER_ROUTE_POINTS = 6;
const WEATHER_STEP_HOURS = 1;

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
// HULPFUNCTIES
// ==================================================

function addIndentedText(parent, text) {
  const row = parent.addStack();
  row.layoutHorizontally();
  row.addSpacer(TEXT_INDENT);
  return row.addText(text);
}

function addEtaText(parent, text, color) {
  const row = parent.addStack();
  row.layoutHorizontally();

  row.addSpacer(TEXT_INDENT);

  const label = row.addText(text);
  label.font = Font.systemFont(9);
  label.textColor = color;
  label.lineLimit = 0;
  label.minimumScaleFactor = 1;

  return label;
}

function addIndentedStack(parent) {
  const row = parent.addStack();
  row.layoutHorizontally();
  row.addSpacer(TEXT_INDENT);
  return row.addStack();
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

  req.timeoutInterval = 30;
  return await req.loadJSON();
}

async function getText(url) {
  const req = new Request(url);
  req.timeoutInterval = 25;
  return await req.loadString();
}

function validPosition(lat, lon) {
  return Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180;
}

// ==================================================
// GARMIN KML VERWERKEN - VERSIE 2.10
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

// KML-coördinaten: longitude,latitude,altitude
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

  // Het eerste punt hoort het dichtst bij Mindelo te liggen.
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

  // 1. Eerst de LineString uitlezen.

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

  // 2. Losse Point-elementen uitlezen.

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

  // 3. Nieuwste losse Point bepalen.

  positions.sort((a, b) => {
    return (b.timestamp || 0) - (a.timestamp || 0);
  });

  const boat = positions[0];

  if (!validPosition(boat.lat, boat.lon)) {
    throw new Error("Ongeldige Garmin GPS-positie");
  }

  if (!boat.gpsFix) {
    throw new Error("Garmin heeft geen geldige GPS-fix");
  }

  // 4. Track kiezen.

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

  // 5. Trackrichting controleren.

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
// DERDE ETA: WIND + STROMING + EXTRAPOLATIE
// ==================================================

async function calculateWeatherETA(current, destination, gpsSpeed, now) {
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
      initialWeather.current * 1.94384;

    const initialCurrentAlong = currentAlongCourse(
      initialCurrentKn,
      initialWeather.currentDirection,
      initialCourse
    );

    const estimatedSTW = Math.max(
      0.5,
      gpsSpeed - initialCurrentAlong
    );

    const initialTWA = angleDifference(
      initialCourse,
      initialWeather.windDirection
    );

    const basePolarSpeed = polarSpeed(
      initialWeather.wind,
      initialTWA
    );

    const calibration = gpsSpeed > 0.5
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
        conditions.current * 1.94384;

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

    // REST VAN DE ROUTE NA DE WEERSVERWACHTING

    const remainingDistance = Math.max(
      0,
      totalRemaining - travelled
    );

    const averageWeatherSpeed = elapsedHours > 0.1
      ? travelled / elapsedHours
      : 0;

    const fallbackSpeed = gpsSpeed > 0.5
      ? gpsSpeed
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

function mapPoint(lat, lon, zoom, ox, oy) {
  const p = worldPixel(lat, lon, zoom);
  return new Point(p.x - ox, p.y - oy);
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

    // Trackrichting opnieuw controleren vanaf Mindelo.
    candidates = orientTrackFromMindelo(candidates);

    // Beginpunt zo dicht mogelijk bij Mindelo zoeken.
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

  // Actuele positie als eindpunt toevoegen indien nodig.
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

  // Kaarttegels ophalen.
  for (let tx = minTX; tx <= maxTX; tx++) {
    for (let ty = minTY; ty <= maxTY; ty++) {
      const n = Math.pow(2, zoom);

      if (ty < 0 || ty >= n) continue;

      const wrappedX = ((tx % n) + n) % n;

      const url =
        `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${ty}.png`;

      try {
        const req = new Request(url);
        req.timeoutInterval = 10;

        req.headers = {
          "User-Agent": "MauiScriptableWidget/2.0"
        };

        const img = await req.loadImage();

        ctx.drawImageInRect(
          img,
          new Rect(
            (tx * TILE - cropX) * MAP_ZOOM_FACTOR,
            (ty * TILE - cropY) * MAP_ZOOM_FACTOR,
            TILE * MAP_ZOOM_FACTOR,
            TILE * MAP_ZOOM_FACTOR
          )
        );
      } catch(e) {
  const errorTitle = addIndentedText(widget, "MAUI");
  errorTitle.font = Font.boldSystemFont(18);
  errorTitle.textColor = C.yellow;

  const errorMessage = addIndentedText(
    widget,
    "FOUT: " + String(e) +
    "\nRegel: " + (e.lineNumber || e.line || "onbekend")
  );

  errorMessage.font = Font.systemFont(10);
  errorMessage.textColor = C.red;

  console.log("MAUI FOUT:", e);
}
    }
  }

  // Gedeelde kaartprojectie.
  function mapPointZoomed(lat, lon) {
    const p = worldPixel(lat, lon, zoom);

    return new Point(
      (p.x - cropX) * MAP_ZOOM_FACTOR,
      (p.y - cropY) * MAP_ZOOM_FACTOR
    );
  }

  // Afgelegde track.
  const trackPixels = track.map(p =>
    mapPointZoomed(p[1], p[2])
  );

  if (trackPixels.length >= 2) {
    drawLine(ctx, trackPixels, C.blue, 4);
  }

  // Posities.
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

  // Resterende route.
  drawDashedLine(ctx, current, destination);

  // Vertrek.
  circle(ctx, start, 6, C.green, C.white);

  addLabel(
    ctx,
    "MINDELO",
    start.x + 10,
    start.y - 10,
    75
  );

  // AIS-schepen.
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

  // Bestemming.
  circle(ctx, destination, 7, C.red, C.white);

  addLabel(
    ctx,
    "BARBADOS",
    destination.x - 95,
    destination.y - 10,
    90
  );

  // Actuele positie Maui.
  circle(ctx, current, 12, C.yellow, C.blue);

  addLabel(
    ctx,
    "MAUI",
    current.x - 20,
    current.y - 30,
    55
  );

  // Kaartbron.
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

widget.backgroundColor = C.bg;
widget.setPadding(16, 24, 16, 24);
widget.spacing = 6;

try {
  const [kml, data] = await Promise.all([
    getText(GARMIN_URL),

    getJSON(NU_URL).catch(e => {
      console.log("Maui API: " + e);
      return {};
    })
  ]);

  const garmin = parseGarminKML(kml);

  const boat = garmin.boat;
  const allTrack = garmin.track;

  const started = Date.now() >= DEPARTURE.getTime();

  // Track selecteren en corrigeren.
  const track = prepareTrack(
    allTrack,
    boat,
    started
  );

  console.log("Garmin trackpunten: " + allTrack.length);
  console.log("Track na selectie: " + track.length);

  // Afstanden.
  const current = {
    lat: boat.lat,
    lon: boat.lon
  };

  let sailed = 0;
  let distanceMethod = "GPS-track";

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
      distanceMethod = "GPS-rechtstreeks";
    }
  }

  const remaining = distanceNM(current, DEST);
  const total = sailed + remaining;

  // Voortgang uitsluitend op basis van hemelsbrede afstand.
  const totalRouteDistance = distanceNM(START, DEST);

  const progress = started && totalRouteDistance > 0
    ? clamp(
        (totalRouteDistance - remaining) /
        totalRouteDistance * 100,
        0,
        100
      )
    : 0;

  // Garmin snelheid: km/u naar knopen.
  const speedKmh = Number(boat.velocity) || 0;
  const speed = speedKmh / 1.852;

  const course = Number(boat.course) || 0;

  // Maui API gegevens.
  const wind = Number(data.boat?.aws_kn) || 0;
  const soc = Number(data.reading?.soc) || 0;
  const solar = Number(data.total_solar_w) || 0;

  // Gemiddelde geografische voortgang.
  const elapsedHours = Math.max(
    0,
    (Date.now() - DEPARTURE.getTime()) / 3600000
  );

  const avgNM = elapsedHours > 0
    ? (totalRouteDistance - remaining) / elapsedHours * 24
    : 0;

  // Afstands-ETA.
  const distanceEtaDays = avgNM > 0
    ? remaining / avgNM
    : null;

  const distanceEtaDate = distanceEtaDays !== null
    ? new Date(
        Date.now() + distanceEtaDays * 24 * 60 * 60 * 1000
      )
    : null;

  const distanceEtaDateText = distanceEtaDate
    ? distanceEtaDate.toLocaleDateString("nl-NL", {
        day: "numeric",
        month: "long"
      })
    : "";

  const distanceEtaTimeText = distanceEtaDate
    ? distanceEtaDate.toLocaleTimeString("nl-NL", {
        hour: "2-digit",
        minute: "2-digit"
      })
    : "";

  // Snelheids-ETA.
  const etaDays = speed > 0
    ? remaining / speed / 24
    : null;

  const etaDate = etaDays !== null
    ? new Date(
        Date.now() + etaDays * 24 * 60 * 60 * 1000
      )
    : null;

  const etaDateText = etaDate
    ? etaDate.toLocaleDateString("nl-NL", {
        day: "numeric",
        month: "long"
      })
    : "";

  const etaTimeText = etaDate
    ? etaDate.toLocaleTimeString("nl-NL", {
        hour: "2-digit",
        minute: "2-digit"
      })
    : "";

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

  // Derde ETA - weer en stroming.
  let weatherETA = {
    date: null,
    days: null,
    error: "Weerberekening niet uitgevoerd"
  };

  if (started && remaining > 1) {
    weatherETA = await calculateWeatherETA(
      current,
      DEST,
      speed,
      Date.now()
    );
  }

  // AIS.
  const ais = Array.isArray(data.ais)
    ? data.ais
    : [];

  // Garmin update-status.
  const lastSeen = boat.timestamp
    ? new Date(boat.timestamp * 1000)
    : null;

  const ageMinutes = lastSeen
    ? (Date.now() - lastSeen.getTime()) / 60000
    : Infinity;

  const isLive = ageMinutes >= 0 && ageMinutes < 60;

  // Titel en ETA-header.
  const headerRow = widget.addStack();
  headerRow.layoutHorizontally();
  headerRow.addSpacer();

  const header = headerRow.addStack();
  header.size = new Size(370, 26);
  header.layoutHorizontally();
  header.bottomAlignContent();

  header.addSpacer(10);

  const title = header.addText("MAUI");
  title.font = Font.boldSystemFont(21);
  title.textColor = C.yellow;

  header.addSpacer();

  const status = header.addText(etaHeaderText);
  status.font = Font.boldSystemFont(9);
  status.textColor = C.yellow;
  status.rightAlignText();

  header.addSpacer(10);

  headerRow.addSpacer();

  // Kaart.
  const map = await makeMap(track, boat, ais);

 const mapRow = widget.addStack();
  mapRow.layoutHorizontally();
  mapRow.addSpacer();

  const mapImage = mapRow.addImage(map);
  mapImage.cornerRadius = 9;
  mapImage.resizable = true;
  mapImage.imageSize = new Size(370, 138);

  mapRow.addSpacer();

  // Oversteek.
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

  // Voortgangsbalk.
  const barRow = widget.addStack();
  barRow.layoutHorizontally();
  barRow.addSpacer(TEXT_INDENT);

  const bar = barRow.addStack();
  bar.size = new Size(0, 8);
  bar.backgroundColor = new Color("#35465B");
  bar.cornerRadius = 4;
  bar.clipsToBounds = true;

  const fill = bar.addStack();

  fill.size = new Size(
    Math.max(1, 296 * progress / 100),
    8
  );

  fill.backgroundColor = C.blue;
  fill.cornerRadius = 4;

  // Afstanden en gemiddelde.
  const statsRow = widget.addStack();
  statsRow.layoutHorizontally();
  statsRow.addSpacer(TEXT_INDENT);

  const stats = statsRow.addStack();
  stats.layoutHorizontally();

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

 // Afstands-ETA.
const distanceEtaLine = addEtaText(
  widget,

  !started
    ? "Afstands-ETA beschikbaar na vertrek"

    : distanceEtaDays === null
      ? "Afstands-ETA niet te berekenen (nog geen gemiddelde voortgang)"

      : "Afstands-ETA: Aankomst over " +
        fmt(distanceEtaDays, 1) +
        " dagen · op " +
        distanceEtaDateText +
        " om " +
        distanceEtaTimeText,

  C.green
);

  // Snelheids-ETA.
const speedEtaLine = addEtaText(
  widget,

  !started
    ? "Snelheids-ETA beschikbaar na vertrek"

    : etaDays === null
      ? "Snelheids-ETA niet te berekenen (geen snelheid)"

      : "Snelheids-ETA: Aankomst over " +
        fmt(etaDays, 1) +
        " dagen · op " +
        etaDateText +
        " om " +
        etaTimeText,

  C.yellow
);

  // Weer-ETA.
  let weatherText;

  if (!started) {
    weatherText = "Weer-ETA beschikbaar na vertrek";

  } else if (weatherETA.date) {
    weatherText =
      "Weer-ETA: Aankomst over " +
      fmt(weatherETA.days, 1) +
      " dagen · op " +
      weatherETA.date.toLocaleDateString("nl-NL", {
        day: "2-digit",
        month: "short"
      }) +
      " om " +
      weatherETA.date.toLocaleTimeString("nl-NL", {
        hour: "2-digit",
        minute: "2-digit"
      }) +
      (weatherETA.extrapolated
        ? " · rest op gemiddelde snelheid"
        : " · volledig op weersverwachting");

  } else {
    const reason = String(
      weatherETA.error || "Onbekende fout"
    )
      .replace(/^Error:\s*/i, "")
      .replace(/\s+/g, " ")
      .trim();

    weatherText =
      "Weer-ETA niet beschikbaar: " +
      reason;
  }

 const weatherLine = addEtaText(
  widget,
  weatherText,
  C.blue
);

  // Bootgegevens.
  const extra = addIndentedText(
    widget,

    `Snelheid ${fmt(speed,1)} kn  ·  Wind ${fmt(wind,1)} kn  ·  Accu ${fmt(soc)}%  ·  Zon ${fmt(solar)} W  ·  Koers ${fmt(course)}°`
  );

  extra.font = Font.systemFont(9);
  extra.textColor = C.muted;

  // Laatste update.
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

widget.refreshAfterDate =
  new Date(Date.now() + 30*60*1000);

Script.setWidget(widget);
Script.complete();

}
module.exports.main = main;
