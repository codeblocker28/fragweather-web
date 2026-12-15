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
    expect(r.weatherFitScore).toBe(94); // 96 - (28-27)*2
    expect(r.warnings).toEqual([]);
    expect(r.expectedProfile).toHaveLength(3);
    expect(r.expectedProfile[0]).toContain('citrus lifts the first minutes over oud');
    expect(r.suggestedApplication).toContain('1 dab on pulse points');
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

  it('hot humid air fit penalty: 96 -14 (heat) -4.5 (humidity) = 78', () => {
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
    expect(r.weatherFitScore).toBe(78);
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
    expect(r.suggestedApplication).toBe('2 sprays base on chest, wait 60s');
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
