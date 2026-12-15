import { describe, expect, it, vi } from 'vitest';

vi.mock('./dexieDb', () => ({
  db: { wearFeedback: {}, wardrobe: {}, weatherCache: {}, meta: {}, binaryCache: {} },
}));

import {
  bandFactor,
  bottleBias,
  bottleKey,
  familyKey,
  latestBottleRating,
  pairBias,
  planBottleToggle,
  type WearFeedbackRecord,
} from './wearFeedback';

const row = (partial: Partial<WearFeedbackRecord>): WearFeedbackRecord => ({
  primaryKey: '',
  secondaryKey: '',
  realFeelC: 24,
  humidity: 60,
  isDay: true,
  rating: 1,
  createdAt: 0,
  ...partial,
});

const citrus = { name: 'Sauvage EDP', brand: 'Dior', accords: [{ name: 'citrus', score: 100 }] };

describe('wear feedback keys', () => {
  it('bottleKey normalizes brand and strips concentration suffixes', () => {
    expect(bottleKey('Armaf', 'Club de Nuit Intense Man')).toBe('armaf|club de nuit intense man');
    expect(bottleKey('Dior', 'Sauvage Eau de Parfum')).toBe('dior|sauvage');
    expect(familyKey('Citrus')).toBe('family:citrus');
    expect(familyKey('  ')).toBe('');
    expect(familyKey(null)).toBe('');
  });
});

describe('bandFactor', () => {
  it('1.0 in-band, 0.5 near-band, 0.25 far', () => {
    const r = row({ realFeelC: 25, humidity: 70 });
    expect(bandFactor(r, 30, 50)).toBe(1.0); // dT 5, dH 20
    expect(bandFactor(r, 35, 85)).toBe(0.5); // dT 10, dH 15
    expect(bandFactor(r, 36, 50)).toBe(0.25); // dT 11
  });
});

describe('bottleBias', () => {
  it('exact bottle match weighs 2.0, family match 1.0', () => {
    const feedback = [
      row({ primaryKey: bottleKey('Dior', 'Sauvage EDP'), rating: 1, realFeelC: 24, humidity: 60 }),
      row({ primaryKey: 'other|thing', secondaryKey: 'family:citrus', rating: -1, realFeelC: 24, humidity: 60 }),
      row({ primaryKey: 'unrelated|x', secondaryKey: 'family:amber', rating: 1, realFeelC: 24, humidity: 60 }),
    ];
    // exact +1*2*1 = +2; family -1*1*1 = -1; total 1
    expect(bottleBias(feedback, citrus, 25, 65)).toBe(1);
  });

  it('dampens far-band feedback to 0.25', () => {
    const feedback = [
      row({ primaryKey: bottleKey('Dior', 'Sauvage EDP'), rating: 1, realFeelC: 30, humidity: 50 }),
      row({ primaryKey: bottleKey('Dior', 'Sauvage EDP'), rating: 1, realFeelC: 30, humidity: 50 }),
    ];
    // each: 1 * 2 * 0.25 = 0.5 -> total 1.0 at far band (0°C/10% vs recorded 30/50)
    expect(bottleBias(feedback, citrus, 0, 10)).toBe(1);
    // near-band (dT 10, dH 0): factor 0.5 -> 1 * 2 * 0.5 * 2 rows = 2
    expect(bottleBias(feedback, citrus, 20, 50)).toBe(2);
  });

  it('clamps to [-15, 15] and ignores unrelated rows', () => {
    const many = Array.from({ length: 20 }, () =>
      row({ primaryKey: bottleKey('Dior', 'Sauvage EDP'), rating: 1 }),
    );
    expect(bottleBias(many, citrus, 24, 60)).toBe(15);
    const manyNeg = many.map((r) => ({ ...r, rating: -1 as const }));
    expect(bottleBias(manyNeg, citrus, 24, 60)).toBe(-15);
    expect(bottleBias([], citrus, 24, 60)).toBe(0);
  });
});

describe('pairBias', () => {
  const base = { name: 'CDNIM', brand: 'Armaf', accords: [{ name: 'pineapple', score: 100 }] };
  const top = { name: 'Baccarat Rouge 540', brand: 'Maison Francis Kurkdjian', accords: [{ name: 'saffron', score: 100 }] };

  it('exact pair weighs 3.0, single-bottle rows weigh 1.0', () => {
    const feedback = [
      row({
        primaryKey: bottleKey('Armaf', 'CDNIM'),
        secondaryKey: bottleKey('Maison Francis Kurkdjian', 'Baccarat Rouge 540'),
        rating: 1,
      }),
      row({ primaryKey: bottleKey('Armaf', 'CDNIM'), rating: 1 }),
    ];
    // 1*3*1 + 1*1*1 = 4 (both recorded in-band for query 24/60)
    expect(pairBias(feedback, base, top, 24, 60)).toBe(4);
  });

  it('swapped pair rows do not count as exact (ordered keys, Android parity)', () => {
    const feedback = [
      row({
        primaryKey: bottleKey('Maison Francis Kurkdjian', 'Baccarat Rouge 540'),
        secondaryKey: bottleKey('Armaf', 'CDNIM'),
        rating: 1,
      }),
    ];
    // primaryKey == topKey -> single-bottle weight 1.0 (not exact-pair 3.0)
    expect(pairBias(feedback, base, top, 24, 60)).toBe(1);
  });
});

describe('wear feedback toggle (persist, shift, clear)', () => {
  const brun = {
    name: 'Liquid Brun',
    brand: 'French Avenue',
    accords: [{ name: 'sweet', score: 100 }],
  };
  const wx = { apparentTemperatureC: 24, humidityPercent: 60 };

  it('Worked adds an in-band record and shifts bias by +2 (bottle weight)', () => {
    const plan = planBottleToggle([], brun, 1, wx, 1000);
    expect(plan.action).toBe('added');
    expect(plan.records).toHaveLength(1);
    expect(plan.records[0].realFeelC).toBe(24);
    expect(plan.records[0].humidity).toBe(60);
    expect(bottleBias(plan.records, brun, 24, 60)).toBe(2);
    expect(latestBottleRating(plan.records, brun)).toBe(1);
  });

  it('tapping Worked again toggles it off and bias returns to 0', () => {
    const first = planBottleToggle([], brun, 1, wx, 1000);
    const second = planBottleToggle(first.records, brun, 1, wx, 2000);
    expect(second.action).toBe('removed');
    expect(second.records).toHaveLength(0);
    expect(bottleBias(second.records, brun, 24, 60)).toBe(0);
    expect(latestBottleRating(second.records, brun)).toBe(0);
  });

  it('Too heavy after Worked stacks to net 0, then toggles off alone', () => {
    const worked = planBottleToggle([], brun, 1, wx, 1000);
    const heavy = planBottleToggle(worked.records, brun, -1, wx, 2000);
    expect(heavy.action).toBe('added');
    expect(bottleBias(heavy.records, brun, 24, 60)).toBe(0); // +2 and -2
    expect(latestBottleRating(heavy.records, brun)).toBe(-1);
    const cleared = planBottleToggle(heavy.records, brun, -1, wx, 3000);
    expect(cleared.action).toBe('removed');
    expect(bottleBias(cleared.records, brun, 24, 60)).toBe(2); // worked remains
  });

  it('out-of-band weather dampens the same tap to +1 (0.5 band)', () => {
    const plan = planBottleToggle([], brun, 1, { apparentTemperatureC: 34, humidityPercent: 60 }, 1000);
    expect(bottleBias(plan.records, brun, 24, 60)).toBe(1); // 2.0 * 0.5
  });
});
