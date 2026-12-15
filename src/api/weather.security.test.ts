import { beforeEach, describe, expect, it, vi } from 'vitest';

const { cacheGet, cachePut } = vi.hoisted(() => ({
  cacheGet: vi.fn(),
  cachePut: vi.fn(),
}));

vi.mock('../lib/dexieDb', () => ({
  db: {
    weatherCache: {
      get: (...a: unknown[]) => cacheGet(...a),
      put: (...a: unknown[]) => cachePut(...a),
    },
  },
}));

import {
  MAX_RESPONSE_BYTES,
  assertHttpsUrl,
  fetchWeatherForCoords,
  getBrowserPosition,
  parseSavedPlace,
  searchCities,
} from './weather';

const json = (body: unknown, status = 200) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

beforeEach(() => {
  cacheGet.mockReset();
  cachePut.mockReset();
  cachePut.mockResolvedValue(undefined);
});

describe('geolocation privacy options', () => {
  it('uses low accuracy, bounded timeout/maximumAge, and rounds coordinates', async () => {
    const getCurrentPosition = vi.fn(
      (success: PositionCallback, _error?: PositionErrorCallback, _opts?: PositionOptions) => {
        success({
          coords: { latitude: 23.8103, longitude: 90.4125 },
        } as GeolocationPosition);
      },
    );
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    try {
      const pos = await getBrowserPosition();
      expect(pos).toEqual({ latitude: 23.81, longitude: 90.41 });
      const opts = getCurrentPosition.mock.calls[0][2] as PositionOptions;
      expect(opts.enableHighAccuracy).toBe(false);
      expect(opts.maximumAge).toBe(60_000);
      expect(opts.timeout).toBeGreaterThan(0);
      expect(opts.timeout).toBeLessThanOrEqual(10_000);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('Open-Meteo network resilience', () => {
  it('refuses non-HTTPS URLs', () => {
    expect(() => assertHttpsUrl('http://api.open-meteo.com/v1/forecast')).toThrow(/HTTPS/i);
    expect(assertHttpsUrl('https://api.open-meteo.com/v1/forecast').protocol).toBe('https:');
  });

  it('rejects captive-portal HTML with a 200 status', async () => {
    cacheGet.mockResolvedValue(undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('<html><body>Captive portal login</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
      ),
    );
    try {
      await expect(fetchWeatherForCoords(23.81, 90.41)).rejects.toThrow(/not JSON/);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('returns 429/500/503 without caching and falls back to cached weather', async () => {
    cacheGet.mockResolvedValue({
      id: 'current',
      temperatureC: 20,
      apparentTemperatureC: 21,
      humidityPercent: 60,
      windSpeedKmh: 5,
      isDay: true,
      weatherCode: 1,
      latitude: 23.81,
      longitude: 90.41,
      fetchedAtMillis: 0,
    });
    for (const status of [429, 500, 503]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ error: true }, status)));
      try {
        const w = await fetchWeatherForCoords(23.81, 90.41);
        expect(w.fromCache).toBe(true);
        expect(cachePut).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllGlobals();
      }
    }
  });

  it('rejects multi-MB / oversized JSON bodies', async () => {
    cacheGet.mockResolvedValue(undefined);
    const huge = `{"pad":"${'x'.repeat(MAX_RESPONSE_BYTES + 1024)}"}`;
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(huge)));
    try {
      await expect(fetchWeatherForCoords(23.81, 90.41)).rejects.toThrow(/exceeded/);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('clamps hostile extreme values and NaN before returning or caching', async () => {
    cacheGet.mockResolvedValue(undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        json({
          current: {
            temperature_2m: 9999,
            apparent_temperature: Number.NaN,
            relative_humidity_2m: -50,
            wind_speed_10m: 5000,
            is_day: 1,
            weather_code: 9999,
          },
        }),
      ),
    );
    try {
      const w = await fetchWeatherForCoords(23.81, 90.41);
      expect(w.temperatureC).toBe(60);
      expect(w.apparentTemperatureC).toBe(60);
      expect(w.humidityPercent).toBe(0);
      expect(w.windSpeedKmh).toBe(400);
      expect(w.weatherCode).toBe(99);
      expect(cachePut).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('searchCities encodes queries and drops malformed results', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      json({
        results: [
          { name: 'Dhaka', country: 'Bangladesh', admin1: 'Dhaka', latitude: 23.8103, longitude: 90.4125 },
          { name: '<img src=x onerror=alert(1)>', country: 'X', latitude: 1, longitude: 2 },
          { name: 'Bad', latitude: 'NaN', longitude: 1 },
          null,
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const res = await searchCities("Dhaka' OR 1=1--");
      expect(res).toHaveLength(2);
      expect(res[0]).toMatchObject({ name: 'Dhaka', latitude: 23.81, longitude: 90.41 });
      const calledUrl = String(fetchMock.mock.calls[0][0]);
      expect(calledUrl).toContain("name=Dhaka'%20OR%201%3D1--");
      expect(calledUrl).not.toContain(' ');
      expect(calledUrl.startsWith('https://')).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects non-finite coordinates', async () => {
    await expect(fetchWeatherForCoords(Number.NaN, 90)).rejects.toThrow(/invalid coordinates/);
  });
});

describe('parseSavedPlace (untrusted localStorage)', () => {
  it('accepts valid places, rounds coordinates and strips control chars', () => {
    const p = parseSavedPlace(
      JSON.stringify({ label: '  Dhaka\u0000\n ', lat: 23.8103, lon: 90.4125, source: 'gps' }),
    );
    expect(p).toEqual({ label: 'Dhaka', latitude: 23.81, longitude: 90.41, source: 'gps' });
  });

  it('rejects malformed, out-of-range, array and polluted values', () => {
    expect(parseSavedPlace(null)).toBeNull();
    expect(parseSavedPlace('not json')).toBeNull();
    expect(parseSavedPlace('[]')).toBeNull();
    expect(parseSavedPlace(JSON.stringify({ label: 'x', lat: '23', lon: 90 }))).toBeNull();
    expect(parseSavedPlace(JSON.stringify({ label: 'x', lat: 999, lon: 90 }))).toBeNull();
    expect(parseSavedPlace(JSON.stringify({ label: 'x', lat: 23, lon: Number.NaN }))).toBeNull();
    const polluted = parseSavedPlace(
      JSON.stringify({ label: 'x', lat: 23, lon: 90, __proto__: { polluted: true } }),
    );
    expect(polluted).not.toBeNull();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(polluted, 'polluted')).toBe(false);
  });

  it('clamps label length and whitelists source', () => {
    const p = parseSavedPlace(
      JSON.stringify({ label: 'A'.repeat(500), lat: 23.81, lon: 90.41, source: 'evil' }),
    );
    expect(p?.label).toHaveLength(80);
    expect(p?.source).toBe('manual');
  });
});
