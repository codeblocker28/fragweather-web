import { describe, expect, it } from 'vitest';
import { simulateWearEvolution, type WearEvolutionInput, type WearWeather } from './wearEvolution';

const hotHumid: WearWeather = { apparentTemperatureC: 32, humidityPercent: 82, windSpeedKmh: 8, isDay: true };
const coldCalm: WearWeather = { apparentTemperatureC: 9, humidityPercent: 55, windSpeedKmh: 4, isDay: false };
const windy: WearWeather = { apparentTemperatureC: 22, humidityPercent: 50, windSpeedKmh: 30, isDay: true };

const freshSpray: WearEvolutionInput = {
  accords: [
    { name: 'citrus', score: 100 },
    { name: 'aquatic', score: 80 },
    { name: 'musky', score: 40 },
  ],
  notesTop: ['Bergamot', 'Grapefruit'],
  notesBase: ['White Musk'],
  longevity: 3.2,
  sillage: 2.7,
  day: 5610,
  night: 2304,
};
const heavyAttar: WearEvolutionInput = {
  accords: [
    { name: 'amber', score: 100 },
    { name: 'sweet', score: 85 },
    { name: 'woody', score: 60 },
  ],
  notesBase: ['Amber', 'Sandalwood'],
  longevity: 4.2,
  sillage: 2.4,
  day: 800,
  night: 2200,
  attarCtx: true,
};

describe('simulateWearEvolution', () => {
  it('is deterministic: identical inputs yield identical output', () => {
    const a = simulateWearEvolution(freshSpray, hotHumid, 'SPRAY', 'EDP');
    const b = simulateWearEvolution(freshSpray, hotHumid, 'SPRAY', 'EDP');
    expect(a).toEqual(b);
  });

  it('hot humid fresh spray: loud volatile opening, humidity amplified', () => {
    const r = simulateWearEvolution(freshSpray, hotHumid, 'SPRAY', 'EDP');
    expect(r.opening.intensity).toBeGreaterThanOrEqual(90);
    expect(r.opening.lines[0]).toContain('Bergamot');
    expect(r.opening.lines[1]).toContain('amplifies');
    expect(r.unit).toBe('sprays');
    expect(r.recommendedSprays).toBe(3); // sillage 2.7 band
  });

  it('cold heavy attar: subdued opening, long oily drydown, dabs not sprays', () => {
    const r = simulateWearEvolution(heavyAttar, coldCalm, 'ATTAR', 'Pure Oil');
    expect(r.opening.intensity).toBeLessThan(70);
    expect(r.opening.lines[0]).toContain('Oil bloom');
    expect(r.unit).toBe('dabs');
    expect(r.longevityHours).toBeCloseTo(12.4, 1); // 4.2/5*12=10.08 +1.5 attar +0.8 Pure Oil = 12.38 -> 12.4
    expect(r.drydown.lines[1]).toContain('evening leaning');
  });

  it('attar blooms slower than the same bottle sprayed (format effect)', () => {
    const spray = simulateWearEvolution(freshSpray, hotHumid, 'SPRAY', 'EDP');
    const attar = simulateWearEvolution(freshSpray, hotHumid, 'ATTAR', 'Pure Oil');
    expect(attar.opening.intensity).toBeLessThan(spray.opening.intensity);
    expect(attar.longevityHours).toBeGreaterThan(spray.longevityHours);
  });

  it('spray count follows sillage bands and strong wind adds one', () => {
    const soft = simulateWearEvolution({ ...freshSpray, sillage: 2.0 }, coldCalm, 'SPRAY', 'EDT');
    expect(soft.recommendedSprays).toBe(4);
    const strong = simulateWearEvolution({ ...freshSpray, sillage: 3.6 }, coldCalm, 'SPRAY', 'Parfum');
    expect(strong.recommendedSprays).toBe(2);
    const windySoft = simulateWearEvolution({ ...freshSpray, sillage: 2.7 }, windy, 'SPRAY', 'EDP');
    expect(windySoft.recommendedSprays).toBe(4); // 3 + 1 wind
    expect(windySoft.heart.lines[1]).toContain('Wind');
  });

  it('unknown longevity/sillage fall back to mid defaults without NaN', () => {
    const r = simulateWearEvolution({ accords: [], longevity: 0, sillage: 0, day: 0, night: 0 }, coldCalm, 'SPRAY', 'EDP');
    expect(Number.isFinite(r.longevityHours)).toBe(true);
    expect(r.longevityHours).toBeCloseTo(7.2, 1); // 3/5*12
    expect(r.summary).toContain('7.2 hours');
    for (const phase of [r.opening, r.heart, r.drydown]) {
      expect(phase.intensity).toBeGreaterThanOrEqual(5);
      expect(phase.intensity).toBeLessThanOrEqual(100);
      expect(phase.lines).toHaveLength(2);
    }
  });
});
