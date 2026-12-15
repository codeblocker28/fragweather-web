import { describe, expect, it } from 'vitest';
import { RING_CIRCUMFERENCE, ringDashoffset } from './ui';
import { blendedTotal, occasionFit, subLabelForCard } from '../lib/occasion';

/**
 * Regression: the suitability ring's number AND arc must both track the
 * occasion-adjusted final score. Liquid Brun clean scenario:
 * weather total 78, Office fit 54 -> blended 71 (delta -7 pts).
 */
describe('suitability ring binds to occasion-adjusted score', () => {
  const liquidBrun = { sillage: 2.6896, longevity: 3.8602, day: 4124, night: 8917 };
  const brunAccords = [
    { name: 'sweet', score: 100 },
    { name: 'warm spicy', score: 97 },
    { name: 'vanilla', score: 95 },
    { name: 'cinnamon', score: 70 },
  ];

  it('Liquid Brun All -> Office: finalScore 78 -> 71 drives number and dashoffset', () => {
    const fit = occasionFit('OFFICE', liquidBrun, brunAccords, false, { windSpeedKmh: 10 }).fit;
    expect(fit).toBe(54);
    const all = 78;
    const office = blendedTotal(all, fit);
    expect(office).toBe(71);

    // Ring arc: less filled at 71 than at 78, empty fraction proportional.
    expect(ringDashoffset(office)).toBeGreaterThan(ringDashoffset(all));
    expect(ringDashoffset(0)).toBeCloseTo(RING_CIRCUMFERENCE, 6);
    expect(ringDashoffset(100)).toBe(0);
    const empty71 = ringDashoffset(71) / RING_CIRCUMFERENCE;
    const empty78 = ringDashoffset(78) / RING_CIRCUMFERENCE;
    expect(empty71).toBeCloseTo(0.29, 6);
    expect(empty78).toBeCloseTo(0.22, 6);
    expect(empty71 / empty78).toBeCloseTo(29 / 22, 6);
  });

  it('clamps out-of-range values', () => {
    expect(ringDashoffset(-5)).toBeCloseTo(RING_CIRCUMFERENCE, 6);
    expect(ringDashoffset(140)).toBe(0);
  });

  it('Date and Party blends also move the arc proportionally', () => {
    const dateFit = occasionFit('DATE', liquidBrun, brunAccords, false, { windSpeedKmh: 10 }).fit;
    const partyFit = occasionFit('PARTY', liquidBrun, brunAccords, false, { windSpeedKmh: 10 }).fit;
    const dateFinal = blendedTotal(78, dateFit);
    const partyFinal = blendedTotal(78, partyFit);
    expect(ringDashoffset(dateFinal)).toBeCloseTo(RING_CIRCUMFERENCE * (1 - dateFinal / 100), 6);
    expect(ringDashoffset(partyFinal)).toBeCloseTo(RING_CIRCUMFERENCE * (1 - partyFinal / 100), 6);
    // ACL: nothing at 78 baseline unless fit equals weather score
    expect(dateFinal).not.toBe(78);
    expect(partyFinal).not.toBe(78);
  });
});

describe('runner-up bar label semantics', () => {
  it('label above the suitability bar names suitability or the occasion delta, never the accord', () => {
    expect(subLabelForCard(null, 0)).toBe("Today's suitability");
    expect(subLabelForCard('Office', -7)).toBe('Office fit −7 pts');
  });
});
