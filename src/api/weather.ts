import { db } from '../lib/dexieDb';

/**
 * Open-Meteo weather + geocoding client (browser port of the Android
 * WeatherRepository). No API key; HTTPS only.
 *
 * Privacy: coordinates are rounded to 2 decimal places (~1.1 km) before
 * any request leaves the device. Results are cached in Dexie
 * `weatherCache` for 30 minutes (single slot, like Android's
 * DataStore cache — which used 2 h; web uses 30 min per spec).
 * Manual refresh = pass { forceRefresh: true }.
 */
export interface Weather {
  temperatureC: number;
  /** RealFeel — Open-Meteo apparent_temperature, °C */
  apparentTemperatureC: number;
  humidityPercent: number;
  windSpeedKmh: number;
  isDay: boolean;
  weatherCode: number;
  latitude: number;
  longitude: number;
  fetchedAtMillis: number;
  fromCache: boolean;
  estimated: boolean;
}

export interface CityResult {
  name: string;
  label: string; // "Dhaka, Dhaka Division, Bangladesh"
  country: string;
  admin1: string | null;
  latitude: number;
  longitude: number;
}

const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_COORD_TOLERANCE = 0.25; // degrees, mirrors Android cache rule
const GEO_TIMEOUT_MS = 6000;

// Response hardening (mirrors Android WeatherSanitizer): a compromised or
// buggy peer must not balloon memory/time or poison scores with garbage
// numbers. Forecast replies are a few KB; 512 KiB is a generous ceiling.
export const MAX_RESPONSE_BYTES = 512 * 1024;
export const MAX_RESPONSE_DURATION_MS = 15_000;
const GEOCODE_MAX_BYTES = 256 * 1024;
const GEOCODE_TIMEOUT_MS = 10_000;

const clampNum = (v: number, lo: number, hi: number, fallback: number): number =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;

/** Refuse to send weather/geocoding requests over anything but HTTPS. */
export function assertHttpsUrl(url: string): URL {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') throw new Error('refusing non-HTTPS request');
  return parsed;
}

/** Bounds-checks raw Open-Meteo `current` numbers before they reach scoring/cache. */
export function sanitizeCurrent(raw: {
  temperature_2m?: unknown;
  apparent_temperature?: unknown;
  relative_humidity_2m?: unknown;
  wind_speed_10m?: unknown;
  is_day?: unknown;
  weather_code?: unknown;
}): {
  temperatureC: number;
  apparentTemperatureC: number;
  humidityPercent: number;
  windSpeedKmh: number;
  isDay: boolean;
  weatherCode: number;
} {
  const num = (v: unknown, fallback: number) => (typeof v === 'number' ? v : fallback);
  const temperatureC = clampNum(num(raw.temperature_2m, 0), -90, 60, 0);
  return {
    temperatureC,
    apparentTemperatureC: clampNum(num(raw.apparent_temperature, temperatureC), -90, 60, temperatureC),
    humidityPercent: Math.round(clampNum(num(raw.relative_humidity_2m, 50), 0, 100, 50)),
    windSpeedKmh: clampNum(num(raw.wind_speed_10m, 0), 0, 400, 0),
    isDay: raw.is_day === undefined ? true : raw.is_day === 1,
    weatherCode: Math.round(clampNum(num(raw.weather_code, 0), 0, 99, 0)),
  };
}

/** fetch + JSON parse with a total time deadline and a hard body-size cap. */
async function fetchBoundedJSON<T>(url: string, maxBytes: number, timeoutMs: number): Promise<T> {
  assertHttpsUrl(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`fetch failed: ${res.status} (${url.split('?')[0]})`);
    // Reject captive-portal HTML / non-JSON bodies before reading them.
    const mime = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (mime !== 'application/json' && !mime.endsWith('+json')) {
      throw new Error('weather response is not JSON');
    }
    if (!res.body) throw new Error('empty response body');
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`response exceeded ${maxBytes} bytes`);
      }
      chunks.push(value);
    }
    const buf = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      buf.set(c, off);
      off += c.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(buf)) as T;
  } finally {
    clearTimeout(timer);
  }
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

export function weatherCodeLabel(code: number): string {
  if (code === 0) return 'Clear sky';
  if (code === 1) return 'Mainly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Fog';
  if (code === 51 || code === 53 || code === 55) return 'Drizzle';
  if (code === 56 || code === 57) return 'Freezing drizzle';
  if (code === 61 || code === 63 || code === 65) return 'Rain';
  if (code === 66 || code === 67) return 'Freezing rain';
  if (code === 71 || code === 73 || code === 75 || code === 77) return 'Snow';
  if (code === 80 || code === 81 || code === 82) return 'Rain showers';
  if (code === 85 || code === 86) return 'Snow showers';
  if (code === 95) return 'Thunderstorm';
  if (code === 96 || code === 99) return 'Thunderstorm with hail';
  return 'Unknown';
}

interface ForecastResponse {
  current?: {
    temperature_2m?: number;
    apparent_temperature?: number;
    relative_humidity_2m?: number;
    wind_speed_10m?: number;
    is_day?: number;
    weather_code?: number;
  };
}

/** Browser geolocation (rounded to 2 dp). Rejects on denial/timeout/unsupported. */
export function getBrowserPosition(): Promise<{ latitude: number; longitude: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('geolocation-unsupported'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: round2(pos.coords.latitude),
          longitude: round2(pos.coords.longitude),
        }),
      (err) => reject(new Error(`geolocation-${err.code}`)),
      { enableHighAccuracy: false, timeout: GEO_TIMEOUT_MS, maximumAge: 60_000 },
    );
  });
}

async function fetchForecast(latitude: number, longitude: number): Promise<Weather> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
    `&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,is_day,weather_code`;
  const data = await fetchBoundedJSON<ForecastResponse>(url, MAX_RESPONSE_BYTES, MAX_RESPONSE_DURATION_MS);
  const c = data.current;
  if (!c) throw new Error('weather response missing current conditions');
  const s = sanitizeCurrent(c);
  const weather: Weather = {
    temperatureC: s.temperatureC,
    apparentTemperatureC: s.apparentTemperatureC,
    humidityPercent: s.humidityPercent,
    windSpeedKmh: s.windSpeedKmh,
    isDay: s.isDay,
    weatherCode: s.weatherCode,
    latitude,
    longitude,
    fetchedAtMillis: Date.now(),
    fromCache: false,
    estimated: false,
  };
  await db.weatherCache.put({
    id: 'current',
    temperatureC: weather.temperatureC,
    apparentTemperatureC: weather.apparentTemperatureC,
    humidityPercent: weather.humidityPercent,
    windSpeedKmh: weather.windSpeedKmh,
    isDay: weather.isDay,
    weatherCode: weather.weatherCode,
    latitude: weather.latitude,
    longitude: weather.longitude,
    fetchedAtMillis: weather.fetchedAtMillis,
  });
  return weather;
}

async function readCache(): Promise<Weather | null> {
  const r = await db.weatherCache.get('current');
  if (!r) return null;
  return { ...r, fromCache: true, estimated: false };
}

/**
 * Weather for explicit coordinates (manual city or manual refresh).
 * Serves the 30-min Dexie cache when fresh and near the coordinates;
 * falls back to stale cache on network failure.
 */
export async function fetchWeatherForCoords(
  latitudeRaw: number,
  longitudeRaw: number,
  opts: { forceRefresh?: boolean } = {},
): Promise<Weather> {
  if (!Number.isFinite(latitudeRaw) || !Number.isFinite(longitudeRaw)) {
    throw new Error('invalid coordinates');
  }
  const latitude = round2(latitudeRaw);
  const longitude = round2(longitudeRaw);
  const cached = await readCache();
  const fresh =
    cached !== null &&
    Date.now() - cached.fetchedAtMillis < CACHE_TTL_MS &&
    Math.abs(cached.latitude - latitude) < CACHE_COORD_TOLERANCE &&
    Math.abs(cached.longitude - longitude) < CACHE_COORD_TOLERANCE;
  if (fresh && !opts.forceRefresh) return cached;
  try {
    return await fetchForecast(latitude, longitude);
  } catch (err) {
    if (cached) return cached; // stale cache beats an error
    throw err;
  }
}

/**
 * Weather via browser geolocation. On geolocation failure, returns the
 * cached reading if one exists; otherwise throws (the UI should then
 * offer manual city search via searchCities()).
 */
export async function getCurrentWeather(
  opts: { forceRefresh?: boolean } = {},
): Promise<Weather> {
  try {
    const pos = await getBrowserPosition();
    return fetchWeatherForCoords(pos.latitude, pos.longitude, opts);
  } catch (err) {
    if (!opts.forceRefresh) {
      const cached = await readCache();
      if (cached) return cached;
    }
    throw err;
  }
}

/** Manual city search via the Open-Meteo Geocoding API (no key). */
/**
 * Reverse geocode rounded GPS coordinates to a real city/locality name
 * (BigDataCloud free client API, no key). Returns null on any failure so
 * callers can fall back to a generic label. Coordinates are rounded to
 * 2 decimal places (~1 km) before leaving the device, like all weather calls.
 */
export async function reverseGeocodeCity(latitude: number, longitude: number): Promise<string | null> {
  const lat = round2(latitude);
  const lon = round2(longitude);
  const url =
    `https://api.bigdatacloud.net/data/reverse-geocode-client` +
    `?latitude=${lat}&longitude=${lon}&localityLanguage=en`;
  try {
    const data = await fetchBoundedJSON<{
      city?: unknown;
      locality?: unknown;
      principalSubdivision?: unknown;
    }>(url, GEOCODE_MAX_BYTES, 8_000);
    const pick = (v: unknown): string | null => {
      if (typeof v !== 'string') return null;
      const clean = v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);
      return clean.length >= 2 ? clean : null;
    };
    return pick(data.city) ?? pick(data.locality) ?? pick(data.principalSubdivision);
  } catch {
    return null;
  }
}

export async function searchCities(query: string): Promise<CityResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const url =
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q.slice(0, 100))}` +
    `&count=6&language=en&format=json`;
  const data = await fetchBoundedJSON<{
    results?: Array<{
      name: string;
      country?: string;
      admin1?: string;
      latitude: number;
      longitude: number;
    }>;
  }>(url, GEOCODE_MAX_BYTES, GEOCODE_TIMEOUT_MS);
  if (!Array.isArray(data.results)) return [];
  const out: CityResult[] = [];
  for (const r of data.results) {
    if (!r || typeof r !== 'object') continue;
    if (typeof r.name !== 'string' || !Number.isFinite(r.latitude) || !Number.isFinite(r.longitude)) continue;
    const clean = (v: unknown, max: number): string =>
      typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '';
    const name = clean(r.name, 80);
    if (!name) continue;
    const country = clean(r.country, 80);
    const admin1 = clean(r.admin1, 80) || null;
    const parts = [name, admin1, country].filter(Boolean);
    out.push({
      name,
      label: parts.join(', '),
      country,
      admin1,
      latitude: round2(r.latitude),
      longitude: round2(r.longitude),
    });
    if (out.length >= 6) break;
  }
  return out;
}

/** Saved place from localStorage (untrusted JSON): validate, clean, round. */
export interface SavedPlace {
  label: string;
  latitude: number;
  longitude: number;
  source: 'gps' | 'manual';
}

export function parseSavedPlace(raw: string | null): SavedPlace | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const o = data as Record<string, unknown>;
  const lat = o.lat;
  const lon = o.lon;
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) return null;
  if (typeof lon !== 'number' || !Number.isFinite(lon) || lon < -180 || lon > 180) return null;
  const label =
    typeof o.label === 'string'
      ? o.label.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80)
      : '';
  const source = o.source === 'gps' || o.source === 'manual' ? o.source : o.gps === true ? 'gps' : 'manual';
  return {
    label: label || 'Current Location',
    latitude: round2(lat),
    longitude: round2(lon),
    source,
  };
}
