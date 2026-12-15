import { describe, expect, it, vi } from 'vitest';

vi.mock('../lib/dexieDb', () => ({
  db: { weatherCache: {}, wardrobe: {}, meta: {}, binaryCache: {}, wearFeedback: {} },
}));

import { round2, sanitizeCurrent, reverseGeocodeCity, MAX_RESPONSE_BYTES, MAX_RESPONSE_DURATION_MS } from './weather';

describe('round2 privacy rounding', () => {
  it('rounds coordinates to 2 decimal places (~1 km)', () => {
    expect(round2(23.8103)).toBe(23.81);
    expect(round2(90.4125)).toBe(90.41);
    expect(round2(-33.8688)).toBe(-33.87);
    expect(round2(2.35221)).toBe(2.35);
    // never leaks more precision than 2dp
    for (const v of [23.8103, 90.4125, -0.12755, 139.76711]) {
      expect(Number.isInteger(Math.round(round2(v) * 100))).toBe(true);
    }
  });
});

describe('sanitizeCurrent hardening', () => {
  it('clamps out-of-range numbers to physical bounds', () => {
    const s = sanitizeCurrent({
      temperature_2m: 200,
      apparent_temperature: -500,
      relative_humidity_2m: 140,
      wind_speed_10m: -5,
      is_day: 0,
      weather_code: 250,
    });
    expect(s.temperatureC).toBe(60);
    expect(s.apparentTemperatureC).toBe(-90);
    expect(s.humidityPercent).toBe(100);
    expect(s.windSpeedKmh).toBe(0);
    expect(s.isDay).toBe(false);
    expect(s.weatherCode).toBe(99);
  });

  it('falls back for NaN / missing / non-numeric values', () => {
    const s = sanitizeCurrent({
      temperature_2m: Number.NaN,
      relative_humidity_2m: 'wet' as unknown as number,
      wind_speed_10m: undefined,
    });
    expect(s.temperatureC).toBe(0);
    expect(s.apparentTemperatureC).toBe(0); // falls back to sanitized temperature
    expect(s.humidityPercent).toBe(50);
    expect(s.windSpeedKmh).toBe(0);
    expect(s.isDay).toBe(true);
  });

  it('keeps sane values untouched', () => {
    const s = sanitizeCurrent({
      temperature_2m: 26.4,
      apparent_temperature: 28.1,
      relative_humidity_2m: 53,
      wind_speed_10m: 7.2,
      is_day: 1,
      weather_code: 1,
    });
    expect(s).toEqual({
      temperatureC: 26.4,
      apparentTemperatureC: 28.1,
      humidityPercent: 53,
      windSpeedKmh: 7.2,
      isDay: true,
      weatherCode: 1,
    });
  });

  it('exposes Android-parity caps (512 KiB / 15 s)', () => {
    expect(MAX_RESPONSE_BYTES).toBe(512 * 1024);
    expect(MAX_RESPONSE_DURATION_MS).toBe(15_000);
  });
});

describe('reverseGeocodeCity', () => {
  const jsonResponse = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

  it('resolves rounded coordinates to the real city name', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ city: 'Dhaka', locality: 'Dhaka' }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const name = await reverseGeocodeCity(23.8103, 90.4125);
      expect(name).toBe('Dhaka');
      const url = String(fetchMock.mock.calls[0][0]);
      expect(url).toContain('api.bigdatacloud.net/data/reverse-geocode-client');
      expect(url).toContain('latitude=23.81');
      expect(url).toContain('longitude=90.41');
      expect(url).not.toContain('23.8103');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('falls back through locality then subdivision, else null', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ locality: 'Gazipur' })));
    try {
      expect(await reverseGeocodeCity(23.99, 90.42)).toBe('Gazipur');
    } finally {
      vi.unstubAllGlobals();
    }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({})));
    try {
      expect(await reverseGeocodeCity(23.99, 90.42)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('returns null when the API is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    try {
      expect(await reverseGeocodeCity(23.81, 90.41)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
