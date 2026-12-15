import { describe, expect, it } from 'vitest';
import {
  accordPhysicsScore,
  encodeCustomAccords,
  idealTemperature,
  moodMatches,
  parseWeighted,
  projectionScore,
  recommendedNotes,
  score,
  scoreWardrobe,
  seasonalScore,
  seasonFor,
  type PerfumeLike,
  type WeatherLike,
  type WeightedTerm,
} from './scoring';

const W = (apparentTemperatureC: number, humidityPercent: number, windSpeedKmh: number): WeatherLike => ({
  apparentTemperatureC,
  humidityPercent,
  windSpeedKmh,
});

const P = (partial: Partial<PerfumeLike>): PerfumeLike => ({
  winter: 0,
  spring: 0,
  summer: 0,
  autumn: 0,
  people: 100,
  accords: [],
  ...partial,
});

const A = (name: string, scoreNum: number): WeightedTerm => ({ name, score: scoreNum });

const JAN = new Date(2026, 0, 15); // winter
const JUL = new Date(2026, 6, 15); // summer

describe('seasonFor', () => {
  it('maps months to seasons', () => {
    expect(seasonFor(new Date(2026, 0, 15))).toBe('WINTER');
    expect(seasonFor(new Date(2026, 3, 15))).toBe('SPRING');
    expect(seasonFor(new Date(2026, 6, 15))).toBe('SUMMER');
    expect(seasonFor(new Date(2026, 9, 15))).toBe('AUTUMN');
  });
});

describe('seasonalScore (40% component)', () => {
  it('returns neutral 50 when people <= 0 or no votes', () => {
    expect(seasonalScore(P({ people: 0, winter: 50 }), 'WINTER')).toBe(50);
    expect(seasonalScore(P({ people: 100 }), 'WINTER')).toBe(50);
  });

  it('peaked season scores 100 (share*200 capped, relative 100)', () => {
    // votes [50,25,25,0]: share .5 -> absolute 100; best 50 -> relative 100
    expect(seasonalScore(P({ winter: 50, spring: 25, summer: 25 }), 'WINTER')).toBe(100);
  });

  it('off-season [100,10,10,10] in summer scores 14 (Android doc parity)', () => {
    // share 10/130=.0769 -> abs 15.38; relative 10; 0.7*15.38+0.3*10 = 13.77 -> 14
    expect(seasonalScore(P({ winter: 100, spring: 10, summer: 10, autumn: 10 }), 'SUMMER')).toBe(14);
  });

  it('in-season [100,10,10,10] in winter scores 100 (Android doc parity)', () => {
    expect(seasonalScore(P({ winter: 100, spring: 10, summer: 10, autumn: 10 }), 'WINTER')).toBe(100);
  });

  it('ALL_SEASON synthetic [25,25,25,25] scores 65 (Android doc parity)', () => {
    // share .25 -> abs 50; relative 100; 0.7*50+0.3*100 = 65
    expect(seasonalScore(P({ winter: 25, spring: 25, summer: 25, autumn: 25 }), 'WINTER')).toBe(65);
  });
});

describe('idealTemperature + accordPhysicsScore (35% component)', () => {
  it('fresh family wants 28°C, amber family wants 12°C', () => {
    expect(idealTemperature([A('citrus', 100)])).toBe(28);
    expect(idealTemperature([A('amber', 100)])).toBe(12);
    expect(idealTemperature([])).toBe(22);
  });

  it('weighted average over top-3 only', () => {
    // (28*100 + 12*100)/200 = 20
    expect(idealTemperature([A('citrus', 100), A('amber', 100)])).toBe(20);
    // 4th accord ignored: oud(12) must not change result
    expect(idealTemperature([A('citrus', 100), A('amber', 100), A('woody', 100), A('oud', 100)]))
      .toBeCloseTo((28 + 12 + 17) / 3);
  });

  it('loses 4 points per °C away from ideal', () => {
    expect(accordPhysicsScore(30, 28)).toBe(92);
    expect(accordPhysicsScore(22, 22)).toBe(100);
    expect(accordPhysicsScore(12, 28)).toBe(36); // cold winter vs fresh ideal
    expect(accordPhysicsScore(-5, 28)).toBe(0); // clamped
  });
});

describe('projectionScore (25% component)', () => {
  it('high humidity (>=75%): fresh +18, heavy -14', () => {
    expect(projectionScore([A('citrus', 100)], W(28, 80, 10)).score).toBe(78);
    expect(projectionScore([A('amber', 100)], W(28, 80, 10)).score).toBe(46);
    expect(projectionScore([A('leather', 100)], W(28, 80, 10)).score).toBe(46);
  });

  it('dry air (<=35%): heavy +10, fresh -8', () => {
    expect(projectionScore([A('amber', 100)], W(28, 30, 10)).score).toBe(70);
    expect(projectionScore([A('citrus', 100)], W(28, 30, 10)).score).toBe(52);
  });

  it('strong wind (>=25 km/h): heavy +16, delicate -16', () => {
    expect(projectionScore([A('woody', 100)], W(20, 50, 30)).score).toBe(76);
    expect(projectionScore([A('white floral', 100)], W(20, 50, 30)).score).toBe(44);
  });

  it('calm air (<=6 km/h): delicate +12, heavy -8', () => {
    expect(projectionScore([A('floral', 100)], W(20, 50, 3)).score).toBe(72);
    expect(projectionScore([A('amber', 100)], W(20, 50, 3)).score).toBe(52);
  });

  it('mid humidity/wind leaves the 60 base untouched', () => {
    const { score: s, notes } = projectionScore([A('citrus', 100)], W(25, 50, 10));
    expect(s).toBe(60);
    expect(notes.some((n) => n.includes('no projection penalty'))).toBe(true);
  });
});

describe('score (40/35/25 integration)', () => {
  const citrusy = P({
    winter: 50, spring: 25, summer: 25, autumn: 0, people: 100,
    accords: [A('citrus', 100)],
  });

  it('hot humid summer day rates a winter-peaked fresh perfume 92', () => {
    // seasonal 100, physics 92 (30 vs 28), projection 78 -> 40+32.2+19.5 = 91.7 -> 92
    const r = score(citrusy, W(30, 80, 10), JAN);
    expect(r.seasonal).toBe(100);
    expect(r.accordPhysics).toBe(92);
    expect(r.projection).toBe(78);
    expect(r.total).toBe(92);
    expect(r.notes.some((n) => n.includes('Community votes peak in winter'))).toBe(true);
  });

  it('cold winter day tanks the same fresh perfume to 58', () => {
    // seasonal 100, physics 8 (5 vs 28), projection 60 -> 40+2.8+15 = 57.8 -> 58
    const r = score(citrusy, W(5, 50, 10), JAN);
    expect(r.accordPhysics).toBe(8);
    expect(r.total).toBe(58);
  });

  it('same perfume in July scores 72 (seasonal share drops)', () => {
    // seasonal 50 (share .25 -> abs 50, rel 50), physics 92, projection 78 -> 71.7 -> 72
    const r = score(citrusy, W(30, 80, 10), JUL);
    expect(r.seasonal).toBe(50);
    expect(r.total).toBe(72);
  });

  it('heavy oud in cold humid windy winter scores 84 (oud is not in the heavy list)', () => {
    const oud = P({
      winter: 80, spring: 10, summer: 5, autumn: 5, people: 100,
      accords: [A('oud', 100)],
    });
    // seasonal 100; ideal 12 -> physics 84 (8°C); projection: "oud" matches
    // neither isHeavy nor isFresh/isDelicate in the Kotlin lists -> base 60.
    // total = 40 + 29.4 + 15 = 84.4 -> 84
    const r = score(oud, W(8, 80, 30), JAN);
    expect(r.accordPhysics).toBe(84);
    expect(r.projection).toBe(60);
    expect(r.total).toBe(84);
  });
});

describe('scoreWardrobe (custom bottles)', () => {
  it('custom winter citrus in summer: synthetic votes [100,10,10,10], people 100', () => {
    const item = {
      perfumeId: 0, name: 'Test', brand: 'Lab',
      customAccords: 'citrus:100', primarySeason: 'WINTER',
    };
    // seasonal 14 (off-season), physics 92, projection 60 -> 5.6+32.2+15 = 52.8 -> 53
    const r = scoreWardrobe(item, null, W(30, 50, 10), JUL);
    expect(r.seasonal).toBe(14);
    expect(r.total).toBe(53);
  });

  it('ALL_SEASON custom woody scores seasonal 65', () => {
    const item = {
      perfumeId: 0, name: 'Test', brand: 'Lab',
      customAccords: 'woody:100', primarySeason: 'ALL_SEASON',
    };
    // seasonal 65; ideal 17 -> physics 100 at 17°C; projection 60 -> 26+35+15 = 76
    const r = scoreWardrobe(item, null, W(17, 50, 10), JAN);
    expect(r.seasonal).toBe(65);
    expect(r.total).toBe(76);
  });

  it('catalogue bottle (no custom accords) scores from its row, not synthetic', () => {
    const item = {
      perfumeId: 42, name: 'Cat', brand: 'Brand',
      customAccords: '', primarySeason: 'ALL_SEASON',
    };
    const cat = P({ winter: 50, spring: 25, summer: 25, accords: [A('citrus', 100)] });
    const viaWardrobe = scoreWardrobe(item, cat, W(30, 80, 10), JAN);
    const direct = score(cat, W(30, 80, 10), JAN);
    expect(viaWardrobe.total).toBe(direct.total);
    expect(viaWardrobe.seasonal).toBe(100); // not the synthetic 65
  });

  it('encodeCustomAccords uses 100, 80, 60… lowercase pipe weights', () => {
    expect(encodeCustomAccords(['Citrus', ' Oud ', 'Musk'])).toBe('citrus:100|oud:80|musk:60');
    expect(parseWeighted('citrus:100|oud:80')).toEqual([A('citrus', 100), A('oud', 80)]);
    expect(parseWeighted('')).toEqual([]);
  });
});

describe('recommendedNotes', () => {
  it('hot day yields the fresh set', () => {
    expect(recommendedNotes(W(31, 50, 10))).toEqual([
      'Citrus', 'Bergamot', 'Aquatic', 'Green Notes', 'Mint',
    ]);
  });

  it('cold humid windy day appends Aquatic at the end (max 6)', () => {
    expect(recommendedNotes(W(10, 80, 30))).toEqual([
      'Amber', 'Vanilla', 'Spicy', 'Leather', 'Woody', 'Aquatic',
    ]);
  });

  it('mild day yields the woody set', () => {
    expect(recommendedNotes(W(20, 50, 10))).toEqual(['Woody', 'Aromatic', 'Floral', 'Lavender']);
  });
});

describe('moodMatches', () => {
  const subject = (terms: string[], physics = 80, format = 'SPRAY') => ({
    accordTerms: terms,
    accordPhysics: physics,
    format,
  });

  it('ALL always matches, even without weather', () => {
    expect(moodMatches('ALL', subject([]), null)).toBe(true);
  });

  it('HOT_HUMID needs RealFeel>=25 AND physics>=60 AND weather present', () => {
    expect(moodMatches('HOT_HUMID', subject(['citrus'], 70), W(30, 80, 10))).toBe(true);
    expect(moodMatches('HOT_HUMID', subject(['citrus'], 70), W(24, 80, 10))).toBe(false);
    expect(moodMatches('HOT_HUMID', subject(['citrus'], 59), W(30, 80, 10))).toBe(false);
    expect(moodMatches('HOT_HUMID', subject(['citrus'], 70), null)).toBe(false);
  });

  it('FRESH matches fresh-family substrings only', () => {
    expect(moodMatches('FRESH', subject(['citrus']), null)).toBe(true);
    expect(moodMatches('FRESH', subject(['fresh spicy']), null)).toBe(true);
    expect(moodMatches('FRESH', subject(['woody']), null)).toBe(false);
  });

  it('WOODY matches woody/oud/cedar/sandal/vetiver', () => {
    expect(moodMatches('WOODY', subject(['oud']), null)).toBe(true);
    expect(moodMatches('WOODY', subject(['cedarwood']), null)).toBe(true);
    expect(moodMatches('WOODY', subject(['citrus']), null)).toBe(false);
  });

  it('ATTARS matches only ATTAR format', () => {
    expect(moodMatches('ATTARS', subject(['citrus'], 80, 'ATTAR'), null)).toBe(true);
    expect(moodMatches('ATTARS', subject(['citrus'], 80, 'SPRAY'), null)).toBe(false);
  });

  it('EVENING matches amber/vanilla/oud/leather/spicy/tobacco/coffee/smoky', () => {
    expect(moodMatches('EVENING', subject(['smoky']), null)).toBe(true);
    expect(moodMatches('EVENING', subject(['vanilla']), null)).toBe(true);
    expect(moodMatches('EVENING', subject(['aquatic']), null)).toBe(false);
  });
});
