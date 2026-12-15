import { describe, expect, it } from 'vitest';
import { computeOccasionDelta, computeSuitability, type SuitabilityPerfume } from './detailScoring';
import type { WardrobeLike, WeatherLike } from './scoring';

const WINTER_DATE = new Date(2026, 0, 15);
const WX: WeatherLike = { apparentTemperatureC: 24, humidityPercent: 60, windSpeedKmh: 10 };

// Liquid Brun catalogue row (perfumes.db v3): oracle winter total 80,
// Office fit 54 -> blended 72 (delta -8); clean base 78 -> 71 (delta -7).
const LIQUID_BRUN: SuitabilityPerfume = {
  name: 'Liquid Brun', brand: 'French Avenue',
  winter: 10854, spring: 2442, summer: 873, autumn: 8762, people: 14529,
  longevity: 3.8602, sillage: 2.6896, day: 4124, night: 8917,
  accords: [
    { name: 'sweet', score: 100 }, { name: 'warm spicy', score: 97 },
    { name: 'vanilla', score: 95 }, { name: 'cinnamon', score: 70 },
    { name: 'white floral', score: 44 }, { name: 'powdery', score: 44 },
  ],
};

const record = { customAccords: '', primarySeason: 'ALL_SEASON' } as unknown as WardrobeLike;

describe('computeOccasionDelta', () => {
  it('Liquid Brun clean scenario: base 78 + Office fit 54 -> -7 pts', () => {
    expect(computeOccasionDelta(78, 54)).toBe(-7);
  });
  it('bias-boosted base 80 -> -8 pts', () => {
    expect(computeOccasionDelta(80, 54)).toBe(-8);
  });
});

describe('computeSuitability (unified Detail pipeline)', () => {
  it('catalogue path: Office adjusts 80 -> 72 with delta -8', () => {
    const r = computeSuitability({
      record, perfume: LIQUID_BRUN, weather: WX, occasion: 'OFFICE',
      isAttar: false, calibration: null, personalBias: 0, date: WINTER_DATE,
    });
    expect(r).not.toBeNull();
    expect(r!.baseScore).toBe(80);
    expect(r!.occasionFit?.fit).toBe(54);
    expect(r!.occasionDelta).toBe(-8);
    expect(r!.occasionAdjustedScore).toBe(72);
    expect(r!.occasionAdjustedScore).toBe(r!.baseScore + r!.occasionDelta);
  });

  it('ALL occasion: no fit, delta 0, adjusted equals base', () => {
    const r = computeSuitability({
      record, perfume: LIQUID_BRUN, weather: WX, occasion: 'ALL',
      isAttar: false, calibration: null, personalBias: 0, date: WINTER_DATE,
    });
    expect(r!.occasionFit).toBeNull();
    expect(r!.occasionDelta).toBe(0);
    expect(r!.occasionAdjustedScore).toBe(r!.baseScore);
  });

  it('wear bias flows into baseScore before the occasion blend', () => {
    const r = computeSuitability({
      record, perfume: LIQUID_BRUN, weather: WX, occasion: 'ALL',
      isAttar: false, calibration: null, personalBias: 2, date: WINTER_DATE,
    });
    expect(r!.baseScore).toBe(82);
  });

  it('custom path: same pipeline scores custom accords', () => {
    const custom = {
      customAccords: 'citrus:100|musky:60',
      primarySeason: 'SUMMER',
    } as unknown as WardrobeLike;
    const r = computeSuitability({
      record: custom, perfume: null, weather: WX, occasion: 'DATE',
      isAttar: false, calibration: null, personalBias: 0, date: WINTER_DATE,
    });
    expect(r).not.toBeNull();
    expect(r!.breakdown.total).toBeGreaterThanOrEqual(0);
    expect(r!.occasionAdjustedScore).toBe(
      Math.max(0, Math.min(100, r!.baseScore + r!.occasionDelta)),
    );
  });
});
