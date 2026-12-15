import { describe, expect, it } from 'vitest';
import { blendedTotal, formatDelta, occasionFit, occasionSubtitle, subLabelForCard, suitabilityBarLabel } from './occasion';
import type { WeightedTerm } from './scoring';

const acc = (...pairs: [string, number][]): WeightedTerm[] => pairs.map(([name, score]) => ({ name, score }));
const calm = { windSpeedKmh: 5 };

describe('blendedTotal (70% weather + 30% occasion fit)', () => {
  it('blends and rounds', () => {
    expect(blendedTotal(80, 50)).toBe(71);
    expect(blendedTotal(61, 82)).toBe(67); // 42.7 + 24.6 = 67.3
  });
  it('clamps to 0..100', () => {
    expect(blendedTotal(100, 100)).toBe(100);
    expect(blendedTotal(0, 0)).toBe(0);
  });
});

describe('occasionFit ALL is neutral', () => {
  it('returns fit 50 with empty tip', () => {
    const f = occasionFit('ALL', { sillage: 4, longevity: 4, day: 10, night: 90 }, acc(['oud', 100]), false, calm);
    expect(f).toEqual({ fit: 50, tip: '', reason: '' });
  });
});

describe('occasionFit OFFICE', () => {
  it('rewards soft citrus daytime scents', () => {
    const f = occasionFit(
      'OFFICE',
      { sillage: 2.0, longevity: 3, day: 80, night: 20 },
      acc(['citrus', 100]),
      false,
      calm,
    );
    expect(f.fit).toBe(82); // 50 +16 sillage +8 citrus +8 dayShare
    expect(f.reason).toContain('clean daytime balance at 80% Day');
    expect(f.tip).toContain('Office');
  });

  it('penalizes beast mode heavy scents, worse in wind', () => {
    const f = occasionFit(
      'OFFICE',
      { sillage: 4.2, longevity: 4, day: 30, night: 70 },
      acc(['oud', 100]),
      false,
      { windSpeedKmh: 30 },
    );
    expect(f.fit).toBe(6); // 50 -18 sillage -12 heavy -8 nightLean -6 wind
    expect(f.reason).toContain('fills a room');
  });

  it('skips metadata components for custom bottles', () => {
    const f = occasionFit('OFFICE', null, acc(['citrus', 100], ['aquatic', 80]), false, calm);
    expect(f.fit).toBe(58); // 50 +8 clean accords
    const attar = occasionFit('OFFICE', null, acc(['citrus', 100]), true, calm);
    expect(attar.fit).toBe(52); // attar penalty -6
  });
});

describe('occasionFit DATE', () => {
  it('rewards intimate warm lingering attars at night', () => {
    const f = occasionFit(
      'DATE',
      { sillage: 3.0, longevity: 4.0, day: 20, night: 80 },
      acc(['vanilla', 100]),
      true,
      calm,
    );
    expect(f.fit).toBe(100); // 50 +12 +12 longevity +10 warm +10 night +6 attar
    expect(f.reason).toContain('warm vanilla character');
  });
});

describe('occasionFit PARTY', () => {
  it('penalizes weak citrus colognes that fade in crowds', () => {
    const f = occasionFit(
      'PARTY',
      { sillage: 2.0, longevity: 2, day: 50, night: 50 },
      acc(['citrus', 100]),
      false,
      calm,
    );
    expect(f.fit).toBe(20); // 50 -16 soft sillage -14 weak citrus fade
    expect(f.reason).toContain('fades fast in a crowd');
  });

  it('rewards bold sweet night scents', () => {
    const f = occasionFit(
      'PARTY',
      { sillage: 3.8, longevity: 3.6, day: 15, night: 85 },
      acc(['sweet', 100], ['amber', 80]),
      false,
      calm,
    );
    expect(f.fit).toBe(92); // 50 +16 sillage +6 longevity +10 bold accords +10 night
  });
});

describe('occasion delta subtitle (Android format)', () => {
  const liquidBrun = {
    sillage: 2.6896,
    longevity: 3.8602,
    day: 4124,
    night: 8917,
  };
  const brunAccords = [
    { name: 'sweet', score: 100 },
    { name: 'warm spicy', score: 97 },
    { name: 'vanilla', score: 95 },
    { name: 'cinnamon', score: 70 },
  ];

  it('Liquid Brun Office: fit 54, blended 72 from weather 80, delta −8 with Android reason', () => {
    const f = occasionFit('OFFICE', liquidBrun, brunAccords, false, calm);
    expect(f.fit).toBe(54); // 50 +12 sillage<=2.8 -8 night-leaning dayShare
    expect(f.reason).toBe('soft 2.7/5 sillage keeps it office-close');
    const blended = blendedTotal(80, f.fit);
    expect(blended).toBe(72);
    expect(occasionSubtitle('Office', blended - 80, f.reason)).toBe(
      'Office fit −8 pts · soft 2.7/5 sillage keeps it office-close',
    );
  });

  it('formats delta signs like Android (+7 / −7 / ±0)', () => {
    expect(formatDelta(7)).toBe('+7');
    expect(formatDelta(-7)).toBe('−7');
    expect(formatDelta(0)).toBe('±0');
    expect(occasionSubtitle('Party', 3, '')).toBe('Party fit +3 pts');
  });

  it('runner-up sub-label: occasion delta wins, else real top accord', () => {
    expect(subLabelForCard('Office', -8, 'fruity')).toBe('Office −8');
    expect(subLabelForCard(null, 0, 'fruity')).toBe('Top accord · Fruity');
    expect(subLabelForCard(null, 0, 'musky')).toBe('Top accord · Musky');
    expect(subLabelForCard(null, 0, '')).toBe('');
  });

  it('runner-up bar right label mirrors suitability, never accord weight 100', () => {
    expect(suitabilityBarLabel(67)).toBe('67%');
    expect(suitabilityBarLabel(42)).toBe('42%');
    expect(suitabilityBarLabel(null)).toBe('—');
  });
});
