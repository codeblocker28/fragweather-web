import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeLayering, layeringScentFromPerfume, type LayeringPerfume } from './layering';
import { parseCommunityCalibration } from './communityCalibration';
import type { WeightedTerm } from './scoring';

const A = (name: string, score: number): WeightedTerm => ({ name, score });
const P = (partial: Partial<LayeringPerfume>): LayeringPerfume => ({
  name: 'P',
  brand: 'B',
  accords: [],
  notesTop: [],
  notesMiddle: [],
  notesBase: [],
  longevity: 0,
  sillage: 0,
  ...partial,
});

describe('analyzeLayering compatibility math', () => {
  it('fresh topper over deep attar base: 62+14+8+6 = 90 Strong Synergy', () => {
    const base = layeringScentFromPerfume(
      P({ name: 'Deep Oud', accords: [A('oud', 100), A('amber', 80)], longevity: 3.5, sillage: 3.0 }),
      'ATTAR',
      'Pure Oil',
    );
    const top = layeringScentFromPerfume(
      P({ name: 'Bright Citrus', accords: [A('citrus', 100), A('bergamot', 80)], longevity: 3.0, sillage: 2.5 }),
      'SPRAY',
      'EDP',
    );
    const r = analyzeLayering(base, top, { apparentTemperatureC: 28, humidityPercent: 65 });
    expect(r.compatibilityScore).toBe(90);
    expect(r.verdict).toBe('Strong Synergy');
    expect(r.weatherFitScore).toBe(56); // physics blend: sillage-weighted indiv totals @28C
    expect(r.warnings).toEqual([]);
    expect(r.expectedProfile).toHaveLength(3);
    expect(r.expectedProfile[0]).toContain('citrus lifts the first minutes over oud');
    expect(r.suggestedApplication).toContain('on pulse points first');
    // blended: citrus100, oud100, amber80, bergamot80 (ties alphabetical)
    expect(r.combinedAccords.map((a) => a.name)).toEqual(['citrus', 'oud', 'amber', 'bergamot']);
    expect(r.combinedAccords.map((a) => a.score)).toEqual([100, 100, 80, 80]);
  });

  it('marine sharp vs animalic clash: -38 lands Heavy Clash', () => {
    const base = layeringScentFromPerfume(P({ name: 'Marine', accords: [A('calone', 90)] }), 'SPRAY', 'EDP');
    const top = layeringScentFromPerfume(
      P({ name: 'Animalic', accords: [A('animalic', 90), A('oud', 80)] }),
      'SPRAY',
      'EDP',
    );
    const r = analyzeLayering(base, top, null);
    // 62 + 6 (default perf balance) - 38 = 30
    expect(r.compatibilityScore).toBe(30);
    expect(r.verdict).toBe('Heavy Clash');
    expect(r.warnings.some((w) => w.includes('Marine vs. animalic clash'))).toBe(true);
    expect(r.weatherDescription).toBeNull();
  });

  it('dual nuclear performers: shared anchor +4, -22 dual, -8 projection overload', () => {
    const mk = (name: string) =>
      layeringScentFromPerfume(
        P({ name, accords: [A('vanilla', 100)], longevity: 4.5, sillage: 4.5 }),
        'SPRAY',
        'EDP',
      );
    const r = analyzeLayering(mk('Bomb A'), mk('Bomb B'), null);
    // 62 + 4 (shared vanilla anchor) - 10 (two heavy bases: both vanilla-deep>=60,
    // no freshness) - 22 (dual nuclear) - 8 (combined sillage 9.0 >= 8.2) = 26
    expect(r.compatibilityScore).toBe(26);
    expect(r.verdict).toBe('Heavy Clash');
    expect(r.warnings.some((w) => w.includes('nuclear'))).toBe(true);
    expect(r.warnings.some((w) => w.includes('Projection overload'))).toBe(true);
  });

  it('hot humid air: Today’s Air Fit follows per-bottle physics, not the old static penalty', () => {
    const base = layeringScentFromPerfume(
      P({ name: 'Deep Oud', accords: [A('oud', 100), A('amber', 80)], longevity: 3.5, sillage: 3.0 }),
      'ATTAR',
      'Pure Oil',
    );
    const top = layeringScentFromPerfume(
      P({ name: 'Bright Citrus', accords: [A('citrus', 100), A('bergamot', 80)], longevity: 3.0, sillage: 2.5 }),
      'SPRAY',
      'EDP',
    );
    const r = analyzeLayering(base, top, { apparentTemperatureC: 34, humidityPercent: 85 });
    expect(r.weatherFitScore).toBe(48); // weighted indiv totals @34C/85%: oud ~36, citrus ~66
    expect(r.weatherDescription).toBe('34° RealFeel · 85% humidity');
  });
});

describe('community combo synergy in layering', () => {
  const calibration = parseCommunityCalibration({
    bottles: [],
    curated_combos: [
      {
        base_name: 'Club de Nuit Intense Man', base_brand: 'Armaf',
        topper_name: 'Baccarat Rouge 540 EDP', topper_brand: 'Maison Francis Kurkdjian',
        base_archetype: 'pineapple birch smoky', topper_archetype: 'saffron amber sweet',
        synergy_boost: 12, order: '2 sprays base on chest, wait 60s', insight: 'Sweet saffron softens birch.',
      },
    ],
  });

  it('exact curated pair adds clamped synergy and shows community pills/order', () => {
    const base = layeringScentFromPerfume(
      P({ name: 'CDNIM', brand: 'Armaf', accords: [A('pineapple', 100)] }),
      'SPRAY',
      'EDT',
    );
    const top = layeringScentFromPerfume(
      P({ name: 'Baccarat Rouge 540', brand: 'Maison Francis Kurkdjian', accords: [A('saffron', 100)] }),
      'SPRAY',
      'EDP',
    );
    const r = analyzeLayering(base, top, null, calibration);
    // base math: 62 + 6 (default perf balance) = 68; synergy +12 -> 80 Strong Synergy
    expect(r.compatibilityScore).toBe(80);
    expect(r.verdict).toBe('Strong Synergy');
    expect(r.communityBadge).toBe('Community-Proven Pair');
    expect(r.communityInsight).toContain('Sweet saffron');
    expect(r.suggestedApplication).toContain('CDNIM EDT');
    expect(r.suggestedApplication).toContain('Baccarat Rouge 540 EDP');
    expect(r.suggestedApplication).not.toContain('wait 60s');
  });

  it('personalBias is added after synergy and clamped', () => {
    const base = layeringScentFromPerfume(P({ name: 'A', accords: [A('citrus', 100)] }), 'SPRAY', 'EDP');
    const top = layeringScentFromPerfume(P({ name: 'B', accords: [A('woody', 100)] }), 'SPRAY', 'EDP');
    const r = analyzeLayering(base, top, null, null, 50);
    expect(r.compatibilityScore).toBe(100);
    expect(r.personalBias).toBe(50);
  });
});

describe('Liquid Brun + Manta regression (archetype leakage bug)', () => {
  const liquidBrun = P({
    name: 'Liquid Brun', brand: 'French Avenue',
    accords: [A('sweet', 100), A('warm spicy', 97), A('vanilla', 95), A('cinnamon', 70), A('white floral', 44), A('powdery', 44)],
    notesTop: ['Cinnamon', 'Orange Blossom', 'Cardamom', 'Bergamot'],
    notesBase: ['Praline', 'Ambroxan', 'Musk', 'Guaiac Wood'],
    longevity: 3.86, sillage: 2.69,
  });
  const manta = P({
    name: 'Manta', brand: 'Ibraheem AlQurashi',
    accords: [A('fruity', 100), A('warm spicy', 64), A('leather', 63), A('oud', 59), A('amber', 59), A('tropical', 51)],
    notesTop: ['Tropical Fruits', 'Saffron', 'Blackcurrant'],
    notesBase: ['Leather', 'Amber', 'Patchouli', 'Vanilla'],
    longevity: 4.68, sillage: 3.56,
  });

  it('Liquid Brun base + Manta topper: physics-only score, both Android warnings, no proven badge or leakage', () => {
    const r = analyzeLayering(layeringScentFromPerfume(liquidBrun), layeringScentFromPerfume(manta), null, null, 0);
    // Web slim DB has no note weights (nominal 20): 62 +4 anchor +4 heavy-on-top -10 two-heavy = 60.
    // Android (real note weights) computes 56 physics +10 synergy on device; slim DB cannot
    // reproduce that boost without the archetype fallback that caused the leakage bug.
    expect(r.compatibilityScore).toBe(60);
    expect(r.verdict).toBe('Experimental');
    expect(r.warnings).toContain('Heavy-on-top layering can smother the base — try swapping the order.');
    expect(r.warnings).toContain('Two heavy bases compete instead of blending.');
    expect(r.communityBadge).toBeNull();
    expect(r.communityInsight).toBeNull();
    const allText = JSON.stringify(r);
    expect(allText).not.toContain('Yara');
    expect(allText).not.toContain('Powdery musk');
  });

  it('swapped order (Manta base + Liquid Brun topper) recalculates to Balanced Blend', () => {
    const r = analyzeLayering(layeringScentFromPerfume(manta), layeringScentFromPerfume(liquidBrun), null, null, 0);
    expect(r.verdict).toBe('Balanced Blend');
    expect(r.compatibilityScore).toBeGreaterThanOrEqual(62);
    expect(r.compatibilityScore).toBeLessThan(80);
    expect(r.communityBadge).toBeNull();
  });
});

describe('Today\u2019s Air Fit weather physics (regression)', () => {
  const hawasIce = P({
    name: 'Hawas Ice', brand: 'Rasasi',
    winter: 1277, spring: 5375, summer: 6355, autumn: 2686, people: 8416,
    accords: [A('fruity', 100), A('citrus', 89), A('sweet', 39), A('fresh', 34), A('aromatic', 32), A('musky', 29), A('powdery', 27), A('fresh spicy', 27)],
    notesTop: ['Apple', 'Italian Lemon', 'Sicilian Bergamot', 'Star Anise'],
    notesMiddle: ['Plum', 'Orange Blossom', 'Cardamon'],
    notesBase: ['Musk', 'Amber', 'Driftwood', 'Moss'],
    longevity: 3.81, sillage: 2.72,
  });
  const supremacyCE = P({
    name: "Supremacy Collector's Edition Pour Homme", brand: 'Afnan',
    winter: 5398, spring: 6503, summer: 6253, autumn: 6095, people: 10137,
    accords: [A('fruity', 100), A('sweet', 88), A('white floral', 79), A('citrus', 76), A('amber', 58), A('mossy', 50), A('tropical', 45), A('animalic', 45)],
    notesTop: ['Pineapple', 'Bergamot', 'White Flowers', 'Apple'],
    notesMiddle: ['Orange Blossom', 'Birch', 'Amber'],
    notesBase: ['oak moss', 'Musk', 'Ambergris'],
    longevity: 4.0, sillage: 2.85,
  });
  const liquidBrun = P({
    name: 'Liquid Brun', brand: 'French Avenue',
    winter: 10854, spring: 2442, summer: 873, autumn: 8762, people: 14529,
    accords: [A('sweet', 100), A('warm spicy', 97), A('vanilla', 95), A('cinnamon', 70), A('white floral', 44), A('powdery', 44)],
    notesTop: ['Cinnamon', 'Orange Blossom', 'Cardamom', 'Bergamot'],
    notesBase: ['Praline', 'Ambroxan', 'Musk', 'Guaiac Wood'],
    longevity: 3.86, sillage: 2.69,
  });
  const manta = P({
    name: 'Manta', brand: 'Ibraheem AlQurashi',
    winter: 13, spring: 10, summer: 2, autumn: 10, people: 26,
    accords: [A('fruity', 100), A('warm spicy', 64), A('leather', 63), A('oud', 59), A('amber', 59), A('tropical', 51)],
    notesTop: ['Tropical Fruits', 'Saffron', 'Blackcurrant'],
    notesBase: ['Leather', 'Amber', 'Patchouli', 'Vanilla'],
    longevity: 4.68, sillage: 3.56,
  });
  const WINTER12 = { apparentTemperatureC: 12, humidityPercent: 84, windSpeedKmh: 8 };
  const SUMMER30 = { apparentTemperatureC: 30, humidityPercent: 70, windSpeedKmh: 8 };
  const JAN = new Date(2026, 0, 15);
  const JUL = new Date(2026, 6, 15);

  it('Hawas Ice + Supremacy in 12C winter air: Today\u2019s Air Fit collapses (<65, never 92)', () => {
    const r = analyzeLayering(
      layeringScentFromPerfume(hawasIce),
      layeringScentFromPerfume(supremacyCE),
      WINTER12, null, 0, JAN,
    );
    expect(r.weatherFitScore).toBeLessThan(65);
    expect(r.weatherNote).toBe('Cool 12°C air mutes fresh citrus/fruity projection — best in warm weather');
    // Drydown lead comes from accords/notes in order, never a stray deep note.
    expect(r.expectedProfile.join(' ')).not.toContain("Hawas Ice's amber");
  });

  it('Hawas Ice + Supremacy in 30C summer air: Today\u2019s Air Fit recovers (>=70)', () => {
    const r = analyzeLayering(
      layeringScentFromPerfume(hawasIce),
      layeringScentFromPerfume(supremacyCE),
      SUMMER30, null, 0, JUL,
    );
    expect(r.weatherFitScore).toBeGreaterThanOrEqual(70);
    expect(r.weatherNote).toBeNull();
  });

  it('Liquid Brun + Manta in 12C winter air: Today\u2019s Air Fit stays high (>=70)', () => {
    const r = analyzeLayering(
      layeringScentFromPerfume(liquidBrun),
      layeringScentFromPerfume(manta),
      WINTER12, null, 0, JAN,
    );
    expect(r.weatherFitScore).toBeGreaterThanOrEqual(70);
    expect(r.weatherNote).toBeNull();
  });
});

describe('applicationOrder uses selected bottle names (leakage regression)', () => {
  const realCal = () =>
    parseCommunityCalibration(JSON.parse(new TextDecoder().decode(readFileSync('public/data/community_calibration.json'))) as unknown);
  const hawas = P({
    name: 'Hawas Ice', brand: 'Rasasi',
    accords: [A('fruity', 100), A('citrus', 89), A('sweet', 39), A('fresh', 34), A('aromatic', 32), A('musky', 29), A('powdery', 27), A('fresh spicy', 27)],
    notesTop: ['Apple', 'Italian Lemon', 'Sicilian Bergamot', 'Star Anise'],
    notesMiddle: ['Plum', 'Orange Blossom', 'Cardamon'],
    notesBase: ['Musk', 'Amber', 'Driftwood', 'Moss'],
    longevity: 3.81, sillage: 2.72,
  });
  const supremacy = P({
    name: "Supremacy Collector's Edition Pour Homme", brand: 'Afnan',
    accords: [A('fruity', 100), A('sweet', 88), A('white floral', 79), A('citrus', 76), A('amber', 58), A('mossy', 50), A('tropical', 45), A('animalic', 45)],
    notesTop: ['Pineapple', 'Bergamot', 'White Flowers', 'Apple'],
    notesMiddle: ['Orange Blossom', 'Birch', 'Amber'],
    notesBase: ['oak moss', 'Musk', 'Ambergris'],
    longevity: 4.0, sillage: 2.85,
  });

  it('Hawas Ice + Supremacy: order names the selected bottles, never the matched combo\u2019s', () => {
    const r = analyzeLayering(layeringScentFromPerfume(hawas), layeringScentFromPerfume(supremacy), null, realCal(), 0);
    expect(r.suggestedApplication).toContain('Hawas Ice');
    expect(r.suggestedApplication).toContain("Supremacy Collector's Edition");
    expect(r.suggestedApplication).not.toContain("L'Aventure");
    expect(r.suggestedApplication).not.toContain('Erba Pura');
    expect(r.suggestedApplication).not.toContain('Yara');
    expect(r.communityBadge).toBe('Community-Proven Pair');
  });

  it('Liquid Brun + Manta with real calibration: no badge, no foreign names anywhere', () => {
    const lb = P({
      name: 'Liquid Brun', brand: 'French Avenue',
      accords: [A('sweet', 100), A('warm spicy', 97), A('vanilla', 95), A('cinnamon', 70), A('white floral', 44), A('powdery', 44)],
      notesTop: ['Cinnamon', 'Orange Blossom', 'Cardamom', 'Bergamot'],
      notesBase: ['Praline', 'Ambroxan', 'Musk', 'Guaiac Wood'],
      longevity: 3.86, sillage: 2.69,
    });
    const manta = P({
      name: 'Manta', brand: 'Ibraheem AlQurashi',
      accords: [A('fruity', 100), A('warm spicy', 64), A('leather', 63), A('oud', 59), A('amber', 59), A('tropical', 51)],
      notesTop: ['Tropical Fruits', 'Saffron', 'Blackcurrant'],
      notesBase: ['Leather', 'Amber', 'Patchouli', 'Vanilla'],
      longevity: 4.68, sillage: 3.56,
    });
    const r = analyzeLayering(layeringScentFromPerfume(lb), layeringScentFromPerfume(manta), null, realCal(), 0);
    expect(r.communityBadge).toBeNull();
    expect(r.suggestedApplication).toContain('Liquid Brun');
    expect(r.suggestedApplication).toContain('Manta');
    expect(JSON.stringify(r)).not.toContain('Yara');
  });
});

describe('layeringScentFromPerfume defaults', () => {
  it('attar-looking catalogue rows default to ATTAR + concentration label', () => {
    const s = layeringScentFromPerfume(P({ name: 'Dehn Oud', brand: 'X', accords: [] }));
    expect(s.format).toBe('ATTAR');
    expect(s.concentration).toBe('Pure Oil');
    const spray = layeringScentFromPerfume(P({ name: 'Hawas Ice EDP', brand: 'Rasasi', accords: [] }));
    expect(spray.format).toBe('SPRAY');
    expect(spray.concentration).toBe('EDP');
  });
});
