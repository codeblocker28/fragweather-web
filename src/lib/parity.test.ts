import { describe, expect, it } from 'vitest';
import { score, type PerfumeLike, type WeatherLike } from './scoring';
import { blendedTotal, occasionFit } from './occasion';

/**
 * Android v1.1.0 parity oracle: expected values computed independently
 * from the Kotlin formulas (ScoringEngine.kt + Occasion.kt) over the
 * source perfumes.db rows. Same bottle + same weather + same occasion
 * must produce the exact same percentages in TypeScript.
 *
 * Scenarios:
 *  W1: apparent 24C, humidity 60%, wind 10 km/h, winter date
 *  W2: apparent 32C, humidity 82%, wind 28 km/h, summer date
 */
const W1: WeatherLike = { apparentTemperatureC: 24, humidityPercent: 60, windSpeedKmh: 10 };
const W2: WeatherLike = { apparentTemperatureC: 32, humidityPercent: 82, windSpeedKmh: 28 };
const WINTER = new Date(2026, 0, 15);
const SUMMER = new Date(2026, 6, 15);

interface Fixture extends PerfumeLike {
  longevity: number;
  sillage: number;
  day: number;
  night: number;
}

const ROYAL_MUSKA: Fixture = {
  name: 'Royal Muska', brand: 'M. Micallef', winter: 234, spring: 390, summer: 248, autumn: 384,
  people: 1911, longevity: 3.0897, sillage: 2.1986, day: 475, night: 188,
  accords: [
    { name: 'musky', score: 100 }, { name: 'powdery', score: 57 }, { name: 'woody', score: 41 },
    { name: 'fruity', score: 26 }, { name: 'sweet', score: 21 }, { name: 'animalic', score: 15 },
  ],
};
const SAUVAGE: Fixture = {
  name: 'Sauvage', brand: 'Dior', winter: 10249, spring: 15159, summer: 14118, autumn: 14014,
  people: 34238, longevity: 3.5924, sillage: 2.5453, day: 15021, night: 13704,
  accords: [
    { name: 'fresh spicy', score: 100 }, { name: 'amber', score: 58 }, { name: 'citrus', score: 56 },
    { name: 'aromatic', score: 48 }, { name: 'musky', score: 39 }, { name: 'woody', score: 35 },
  ],
};
const HAWAS_ICE: Fixture = {
  name: 'Hawas Ice', brand: 'Rasasi', winter: 1277, spring: 5375, summer: 6355, autumn: 2686,
  people: 8416, longevity: 3.8102, sillage: 2.7229, day: 5610, night: 2304,
  accords: [
    { name: 'fruity', score: 100 }, { name: 'citrus', score: 89 }, { name: 'sweet', score: 39 },
    { name: 'fresh', score: 34 }, { name: 'aromatic', score: 32 }, { name: 'musky', score: 29 },
  ],
};
const LIQUID_BRUN: Fixture = {
  name: 'Liquid Brun', brand: 'French Avenue', winter: 10854, spring: 2442, summer: 873, autumn: 8762,
  people: 14529, longevity: 3.8602, sillage: 2.6896, day: 4124, night: 8917,
  accords: [
    { name: 'sweet', score: 100 }, { name: 'warm spicy', score: 97 }, { name: 'vanilla', score: 95 },
    { name: 'cinnamon', score: 70 }, { name: 'white floral', score: 44 }, { name: 'powdery', score: 44 },
  ],
};

const BOTTLES: { label: string; p: Fixture; w1: [number, number, number, number]; w2: [number, number, number, number]; fits: Record<string, [number, number]> }[] = [
  {
    // [seasonal, physics, projection, total] per scenario; fits: occasion -> [fit, blendedW1]
    label: 'Royal Muska',
    p: ROYAL_MUSKA,
    w1: [44, 69, 60, 57],
    w2: [47, 37, 46, 43],
    fits: { OFFICE: [78, 63], CLASS: [58, 57], DATE: [46, 54], PARTY: [28, 48] },
  },
  {
    label: 'Sauvage',
    p: SAUVAGE,
    w1: [47, 99, 60, 68],
    w2: [65, 67, 80, 69],
    fits: { OFFICE: [58, 65], CLASS: [68, 68], DATE: [78, 71], PARTY: [66, 67] },
  },
  {
    label: 'Hawas Ice',
    p: HAWAS_ICE,
    w1: [17, 94, 60, 55],
    w2: [87, 74, 80, 81],
    fits: { OFFICE: [78, 62], CLASS: [88, 65], DATE: [66, 58], PARTY: [60, 57] },
  },
  {
    label: 'Liquid Brun',
    p: LIQUID_BRUN,
    w1: [96, 75, 60, 80],
    w2: [8, 43, 62, 34],
    fits: { OFFICE: [54, 72], CLASS: [66, 76], DATE: [94, 84], PARTY: [76, 79] },
  },
];

describe('Android v1.1.0 scoring parity (oracle-computed)', () => {
  for (const b of BOTTLES) {
    it(`${b.label}: W1 winter 24C breakdown matches`, () => {
      const s = score(b.p, W1, WINTER);
      expect([s.seasonal, s.accordPhysics, s.projection, s.total]).toEqual(b.w1);
    });
    it(`${b.label}: W2 summer 32C humid windy breakdown matches`, () => {
      const s = score(b.p, W2, SUMMER);
      expect([s.seasonal, s.accordPhysics, s.projection, s.total]).toEqual(b.w2);
    });
    it(`${b.label}: occasion fits + blended totals match (W1)`, () => {
      const total = score(b.p, W1, WINTER).total;
      for (const [occ, [fit, blended]] of Object.entries(b.fits)) {
        const f = occasionFit(occ as 'OFFICE' | 'CLASS' | 'DATE' | 'PARTY', b.p, b.p.accords, false, W1);
        expect(f.fit, `${b.label} ${occ} fit`).toBe(fit);
        expect(blendedTotal(total, f.fit), `${b.label} ${occ} blended`).toBe(blended);
      }
    });
  }

  it('Royal Muska CLASS edge: raw-float sillage 2.1986 stays below the 2.2 band', () => {
    // Android uses the raw average (2.1986 < 2.2 -> -8 branch); the x10-rounded
    // value (2.2) would take the +14 branch. Raw REAL storage keeps parity.
    const f = occasionFit('CLASS', ROYAL_MUSKA, ROYAL_MUSKA.accords, false, W1);
    expect(f.fit).toBe(58);
  });
});
