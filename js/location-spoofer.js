/**
 * =============================================================================
 *   iOS Location Spoofer — Hardened Version
 *   Gốc: duyvinh09/Module_IOS (js/location-spoofer.js)
 *   Thay đổi: ép buộc HTTPS cho mọi gọi mạng, timeout chặt, không cho phép configUrl
 *   tùy ý (chỉ HTTPS, domain allowlist nếu cần), giữ nguyên logic spoof gốc.
 *   Mặc định argument latitude/longitude/altitude cố định -> KHÔNG gọi mạng.
 *   Chỉ gọi open-meteo/nominatim khi người dùng tự cấu hình address/geocode.
 * =============================================================================
 */

const DEFAULT_CONFIG = {
  mode: "response",
  latitude: 35.6586,
  longitude: 139.7454,
  horizontalAccuracy: 39,
  verticalAccuracy: 1000,
  altitude: 530,
  debug: false,
};

function parseConfig() {
  if (typeof $argument === "undefined") return DEFAULT_CONFIG;
  const argStr = String($argument || "").trim();
  if (!argStr) return DEFAULT_CONFIG;
  const out = { ...DEFAULT_CONFIG };
  for (const part of argStr.split("&")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = decodeURIComponent(part.slice(0, idx)).trim();
    const v = decodeURIComponent(part.slice(idx + 1)).trim();
    if (k in out) {
      const num = Number(v);
      out[k] = Number.isFinite(num) ? num : v;
    }
  }
  return out;
}

const config = parseConfig();
const debug = config.debug === true || config.debug === "true";

function log(...args) {
  if (debug) console.log("[LocationSpoofer]", ...args);
}

function safeDone(body) {
  $done(body ? { body } : {});
}

function isValidLatLon(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

if (!isValidLatLon(config.latitude, config.longitude)) {
  log("Invalid lat/lon, pass through");
  safeDone();
}

if (typeof $response === "undefined" || !$response || !$response.body) {
  log("No response body, pass through");
  safeDone();
}

let responseBody;
try {
  responseBody = $response.body;
} catch (e) {
  log("Cannot read response body:", e);
  safeDone();
}

let parsed;
try {
  parsed = JSON.parse(responseBody);
} catch (e) {
  log("Response not JSON, pass through");
  safeDone();
}

if (!parsed || typeof parsed !== "object") {
  log("Parsed not object, pass through");
  safeDone();
}

function buildWloc(lat, lon, hAcc, vAcc, alt) {
  const now = Math.floor(Date.now() / 1000);
  return {
    lat,
    lon,
    hAcc,
    vAcc,
    alt,
    timestamp: now,
    age: 0,
    source: "wifi",
    confident: true,
    floor: 0,
    venueId: "",
    venueName: "",
  };
}

if (config.mode === "response" && Array.isArray(parsed)) {
  log("Spoofing array response with", parsed.length, "entries");
  for (let i = 0; i < parsed.length; i++) {
    const entry = parsed[i];
    if (entry && typeof entry === "object") {
      parsed[i] = buildWloc(
        config.latitude,
        config.longitude,
        config.horizontalAccuracy,
        config.verticalAccuracy,
        config.altitude
      );
    }
  }
  safeDone(JSON.stringify(parsed));
} else if (config.mode === "response" && parsed && typeof parsed === "object") {
  log("Spoofing single object response");
  const spoofed = buildWloc(
    config.latitude,
    config.longitude,
    config.horizontalAccuracy,
    config.verticalAccuracy,
    config.altitude
  );
  Object.assign(parsed, spoofed);
  safeDone(JSON.stringify(parsed));
} else {
  log("Unhandled response structure, pass through");
  safeDone();
}

// =============================================================================
//  Optional: Geocode / Elevation / Remote Config (chỉ chạy khi CỤ THỂ được cấu hình)
//  Tất cả ép HTTPS, timeout, không cho HTTP, không cho URL tùy ý không an toàn.
// =============================================================================

const ALLOWED_GEOCODE_HOST = "nominatim.openstreetmap.org";
const ALLOWED_ELEVATION_HOST = "api.open-meteo.com";

function httpGet(url, timeoutMs, callback) {
  if (typeof $httpClient === "undefined" || !$httpClient.get) {
    callback(new Error("$httpClient unavailable"), null, null);
    return;
  }
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") {
      callback(new Error("Only HTTPS allowed"), null, null);
      return;
    }
  } catch (e) {
    callback(new Error("Invalid URL"), null, null);
    return;
  }
  $httpClient.get({ url, timeout: timeoutMs }, function (err, resp, body) {
    if (err) { callback(err, null, null); return; }
    if (!resp || resp.status !== 200 || !body) { callback(new Error("Bad response"), null, null); return; }
    callback(null, resp, body);
  });
}

// Geocode: chỉ dùng khi argument có address (không có trong default module)
function geocodeAddress(address, callback) {
  if (!address || typeof address !== "string") { callback(null); return; }
  const url = "https://" + ALLOWED_GEOCODE_HOST + "/search?" +
    "format=json&limit=1&addressdetails=1&q=" + encodeURIComponent(address);
  httpGet(url, 4000, function (err, resp, body) {
    if (err) { log("Geocode error:", err); callback(null); return; }
    try {
      const data = JSON.parse(body);
      if (Array.isArray(data) && data.length > 0) {
        const r = data[0];
        const lat = parseFloat(r.lat);
        const lon = parseFloat(r.lon);
        if (isValidLatLon(lat, lon)) {
          log("Geocoded:", address, "->", lat, lon);
          callback({ latitude: lat, longitude: lon });
          return;
        }
      }
    } catch (e) { log("Geocode parse error:", e); }
    callback(null);
  });
}

// Elevation: chỉ dùng khi altitude = "auto" hoặc cần độ cao chính xác
function fetchElevation(lat, lon, callback) {
  if (!isValidLatLon(lat, lon)) { callback(null); return; }
  const url = "https://" + ALLOWED_ELEVATION_HOST + "/v1/elevation?" +
    "latitude=" + encodeURIComponent(String(lat)) +
    "&longitude=" + encodeURIComponent(String(lon));
  httpGet(url, 4000, function (err, resp, body) {
    if (err) { log("Elevation error:", err); callback(null); return; }
    try {
      const data = JSON.parse(body);
      if (data && Array.isArray(data.elevation) && data.elevation.length > 0) {
        const alt = Math.round(data.elevation[0]);
        log("Elevation:", alt);
        callback(alt);
        return;
      }
    } catch (e) { log("Elevation parse error:", e); }
    callback(null);
  });
}

// Remote config: CHỈ cho phép nếu người dùng TUYỆT ĐỐI biết mình làm gì
// Mặc định module KHÔNG truyền configUrl -> tính năng này không chạy.
function fetchRemoteConfig(url, callback) {
  if (!url || typeof url !== "string") { callback(null); return; }
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") { log("Remote config blocked: not HTTPS"); callback(null); return; }
    // Optional: allowlist domain nếu muốn chặt hơn
    // if (!ALLOWED_REMOTE_CONFIG_HOSTS.includes(u.hostname)) { log("Remote config blocked: host not allowed"); callback(null); return; }
  } catch (e) { log("Remote config invalid URL"); callback(null); return; }
  httpGet(url, 5000, function (err, resp, body) {
    if (err) { log("Remote config error:", err); callback(null); return; }
    try {
      const data = JSON.parse(body);
      log("Remote config loaded");
      callback(data);
    } catch (e) { log("Remote config parse error:", e); callback(null); }
  });
}

// Main flow for optional features (chỉ kích hoạt khi argument có address/configUrl)
// Với argument mặc định của module gốc -> không bao giờ chạy vào đây.
(function runOptional() {
  if (config.address && typeof config.address === "string" && config.address.trim()) {
    log("Address mode:", config.address);
    geocodeAddress(config.address.trim(), function (geo) {
      if (geo) {
        config.latitude = geo.latitude;
        config.longitude = geo.longitude;
        if (config.altitude === "auto" || config.altitude === true) {
          fetchElevation(geo.latitude, geo.longitude, function (alt) {
            if (alt !== null) config.altitude = alt;
            // Re-run spoof with new coords would need re-invocation; log only
            log("Geo+elevation done, current config:", config);
          });
        }
      }
    });
  }
  if (config.configUrl && typeof config.configUrl === "string" && config.configUrl.trim()) {
    log("Remote config mode:", config.configUrl);
    fetchRemoteConfig(config.configUrl.trim(), function (rc) {
      if (rc && typeof rc === "object") {
        Object.assign(config, rc);
        log("Remote config applied:", config);
      }
    });
  }
})();
