import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  EXPECTED_SHA256,
  bottleKeys,
  parseCommunityCalibration,
  parseVerified,
  type CommunityCalibration as Cal,
} from './communityCalibration';
import { CommunityCalibration } from './communityCalibration';

const BOTTLE = {
  name: 'Hawas Ice',
  brand: 'Rasasi',
  tags: ['beast_mode', 'high_heat_king'],
  heat_mod: 10,
  humidity_mod: 8,
  cold_mod: -4,
  note: 'Cuts through high heat.',
};

describe('parseCommunityCalibration clamping + dedupe', () => {
  it('clamps climate mods to [-12,12] and synergy to [8,15]', () => {
    const cal = parseCommunityCalibration({
      bottles: [{ ...BOTTLE, heat_mod: 99, humidity_mod: -99, cold_mod: 5 }],
      curated_combos: [
        {
          base_name: 'A', base_brand: 'X', topper_name: 'B', topper_brand: 'Y',
          base_archetype: 'fresh', topper_archetype: 'woody', synergy_boost: 99,
          order: '', insight: '',
        },
        {
          base_name: 'C', base_brand: 'X', topper_name: 'D', topper_brand: 'Y',
          base_archetype: 'fresh', topper_archetype: 'woody', synergy_boost: 2,
          order: '', insight: '',
        },
      ],
    });
    expect(cal.bottles[0].heatMod).toBe(12);
    expect(cal.bottles[0].humidityMod).toBe(-12);
    expect(cal.bottles[0].coldMod).toBe(5);
    expect(cal.combos[0].synergyBoost).toBe(15);
    expect(cal.combos[1].synergyBoost).toBe(8); // below-floor clamped up (Kotlin coerceIn)
  });

  it('dedupes bottles by brand|name and combos by sorted name pair', () => {
    const cal = parseCommunityCalibration({
      bottles: [BOTTLE, { ...BOTTLE, name: 'hawas ice', brand: 'RASASI' }],
      curated_combos: [
        { base_name: 'A', topper_name: 'B', synergy_boost: 10 },
        { base_name: 'b', topper_name: 'a', synergy_boost: 12 },
      ],
    });
    expect(cal.bottles).toHaveLength(1);
    expect(cal.combos).toHaveLength(1);
    expect(cal.combos[0].synergyBoost).toBe(10); // first wins
  });

  it('skips blank-name bottles and blank-pair combos', () => {
    const cal = parseCommunityCalibration({
      bottles: [{ name: '  ', brand: 'X' }, BOTTLE],
      curated_combos: [{ base_name: '', topper_name: 'B' }, { base_name: 'A', topper_name: 'B' }],
    });
    expect(cal.bottles).toHaveLength(1);
    expect(cal.combos).toHaveLength(1);
  });
});

describe('alias + concentration resolution', () => {
  const cal: Cal = parseCommunityCalibration({
    bottles: [
      { name: 'Club de Nuit Intense Man', brand: 'Armaf', tags: ['beast_mode'], heat_mod: 9, humidity_mod: -6, cold_mod: -3, note: '' },
      { name: 'Baccarat Rouge 540', brand: 'Maison Francis Kurkdjian', tags: ['compliment_magnet'], heat_mod: 4, humidity_mod: 0, cold_mod: 6, note: '' },
      BOTTLE,
    ],
    curated_combos: [
      {
        base_name: 'Club de Nuit Intense Man', base_brand: 'Armaf',
        topper_name: 'Baccarat Rouge 540 EDP', topper_brand: 'Maison Francis Kurkdjian',
        base_archetype: 'pineapple birch smoky', topper_archetype: 'saffron amber sweet',
        synergy_boost: 12, order: '2 sprays base, 1 spray topper', insight: 'Sweet saffron softens birch.',
      },
    ],
  });

  it('resolves CDNIM initials alias', () => {
    expect(cal.bottleFor({ brand: 'Armaf', name: 'CDNIM' })?.name).toBe('Club de Nuit Intense Man');
    expect(cal.bottleFor({ brand: 'armaf', name: 'Club de Nuit Intense EDP' })?.name).toBe('Club de Nuit Intense Man');
  });

  it('resolves BR540 alias + strips concentration suffixes', () => {
    expect(cal.bottleFor({ brand: 'Maison Francis Kurkdjian', name: 'BR540 EDP' })?.name).toBe('Baccarat Rouge 540');
    expect(cal.bottleFor({ brand: 'Maison Francis Kurkdjian', name: 'Baccarat Rouge 540 Extrait' })?.name).toBe(
      'Baccarat Rouge 540',
    );
  });

  it('badgeFor prettifies the first tag', () => {
    expect(cal.badgeFor({ brand: 'Rasasi', name: 'Hawas Ice' })).toBe('Community: Beast Mode');
    expect(cal.badgeFor({ brand: 'Nobody', name: 'Unknown' })).toBeNull();
  });

  it('climateModifierFor: heat/cold/humidity-half with [-12,12] clamp', () => {
    const hawas = { brand: 'Rasasi', name: 'Hawas Ice' }; // heat 10, hum 8, cold -4
    expect(cal.climateModifierFor(hawas, 30, 50)).toBe(10);
    expect(cal.climateModifierFor(hawas, 30, 80)).toBe(12); // 10 + trunc(8/2)=14 -> clamped 12
    expect(cal.climateModifierFor(hawas, 8, 50)).toBe(-4);
    expect(cal.climateModifierFor(hawas, 20, 80)).toBe(4); // 0 + 4
    expect(cal.climateModifierFor({ brand: 'X', name: 'Y' }, 30, 80)).toBe(0);
    // Kotlin Int division truncates toward zero: CDNIM humidity -6 -> -3 when humid
    expect(cal.climateModifierFor({ brand: 'Armaf', name: 'CDNIM' }, 20, 90)).toBe(-3);
  });

  it('comboFor exact match beats archetypes, either orientation', () => {
    const combo = cal.comboFor(
      { brand: 'Armaf', name: 'CDNIM', accords: [] },
      { brand: 'Maison Francis Kurkdjian', name: 'Baccarat Rouge 540', accords: [] },
    );
    expect(combo?.synergyBoost).toBe(12);
    const swapped = cal.comboFor(
      { brand: 'Maison Francis Kurkdjian', name: 'BR540', accords: [] },
      { brand: 'Armaf', name: 'Club de Nuit Intense Man', accords: [] },
    );
    expect(swapped?.synergyBoost).toBe(12);
  });

  it('comboFor archetype overlap no longer matches (exact pair only, no foreign leakage)', () => {
    const hit = cal.comboFor(
      { brand: 'Z', name: 'Z1', accords: [{ name: 'pineapple', score: 100 }, { name: 'birch', score: 90 }] },
      { brand: 'Z', name: 'Z2', accords: [{ name: 'saffron', score: 100 }, { name: 'ambergris', score: 80 }] },
    );
    // Archetype tokens overlap the curated combo, but without an exact
    // bottle pair there is no boost/badge/insight — by design.
    expect(hit).toBeNull();

    const miss = cal.comboFor(
      { brand: 'Z', name: 'Z1', accords: [{ name: 'citrus', score: 100 }] },
      { brand: 'Z', name: 'Z2', accords: [{ name: 'saffron', score: 100 }] },
    );
    expect(miss).toBeNull();
  });
});

describe('SHA-256 integrity gate', () => {
  it('accepts the shipped asset and rejects a tampered copy', async () => {
    const bytes = readFileSync('public/data/community_calibration.json');
    const cal = await parseVerified(bytes);
    expect(cal).not.toBeNull();
    expect(cal!.bottles.length).toBe(233);
    expect(cal!.combos.length).toBe(253);
    expect(EXPECTED_SHA256).toBe('202f8cac4345832feaf994f62b27bec42e74271a671ea6e3b3e5a720eda70211');

    const tampered = new Uint8Array(bytes);
    tampered[100] ^= 0xff;
    expect(await parseVerified(tampered)).toBeNull();
    expect(await parseVerified(bytes, '0'.repeat(64))).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Badge season-consistency regression (A*Men / Spicebomb High Heat King bug)
// Real DB season votes + accords (perfumes.db v3):
//   A*Men       W5047 Sp1070 Su536 A3485 lon4.24 sil3.12 warm spicy/sweet/caramel
//   Spicebomb   W6930 Sp2278 Su902 A6265 lon3.54 sil2.50 warm spicy/cinnamon/tobacco
//   Hawas Ice   W1277 Sp5375 Su6355 A2686 lon3.81 sil2.72 fruity/citrus/sweet/fresh
// ---------------------------------------------------------------------------
const AMEN_STATS = {
  brand: 'Mugler', name: 'A*Men', winter: 5047, spring: 1070, summer: 536, autumn: 3485,
  longevity: 4.24, sillage: 3.12,
  accords: [
    { name: 'warm spicy', score: 100 }, { name: 'sweet', score: 100 },
    { name: 'caramel', score: 93 }, { name: 'vanilla', score: 79 },
  ],
};
const SPICEBOMB_STATS = {
  brand: 'Viktor&Rolf', name: 'Spicebomb', winter: 6930, spring: 2278, summer: 902, autumn: 6265,
  longevity: 3.54, sillage: 2.5,
  accords: [
    { name: 'warm spicy', score: 100 }, { name: 'cinnamon', score: 71 },
    { name: 'tobacco', score: 58 }, { name: 'sweet', score: 39 },
  ],
};
const HAWAS_STATS = {
  brand: 'Rasasi', name: 'Hawas Ice', winter: 1277, spring: 5375, summer: 6355, autumn: 2686,
  longevity: 3.81, sillage: 2.72,
  accords: [
    { name: 'fruity', score: 100 }, { name: 'citrus', score: 89 },
    { name: 'sweet', score: 39 }, { name: 'fresh', score: 34 },
  ],
};

const calWith = (bottles: unknown[]) => parseCommunityCalibration({ bottles, curated_combos: [] });
const entry = (name: string, brand: string, tags: string[]) => ({
  name, brand, tags, heat_mod: 0, humidity_mod: 0, cold_mod: 0, note: '',
});

describe('community badge season consistency', () => {
  it('single-word names never mint 1-letter initials keys (root cause)', () => {
    const amenKeys = bottleKeys('Mugler', 'A*Men');
    expect(amenKeys.has('a')).toBe(false);
    expect(amenKeys.has('mugler|a')).toBe(false);
    expect(bottleKeys('Viktor&Rolf', 'Spicebomb').has('s')).toBe(false);
    // Intended multiword aliases still work.
    expect(bottleKeys('Armaf', 'Club de Nuit Intense Man').has('cdnim')).toBe(true);
  });

  it('A*Men and Spicebomb without curated entries get weather-true winter badges (no Atlas/Suqraat collision)', () => {
    const cal = calWith([
      entry('Atlas', 'Lattafa', ['high_heat_king']),
      entry('Suqraat', 'Lattafa', ['high_heat_king']),
    ]);
    // A*Men: winter share .50, sillage 3.12 -> Cold Weather Beast (never High Heat King).
    expect(cal.badgeFor(AMEN_STATS)).toBe('Community: Cold Weather Beast');
    // Spicebomb: winter share .42, softer sillage -> Winter King.
    expect(cal.badgeFor(SPICEBOMB_STATS)).toBe('Community: Winter King');
  });

  it('even with a wrong high_heat_king tag, winter-dominant bottles never keep it', () => {
    const cal = calWith([
      entry('A*Men', 'Mugler', ['high_heat_king']),
      entry('Spicebomb', 'Viktor&Rolf', ['high_heat_king']),
    ]);
    // A*Men: winter share .50, sillage 3.12 -> cold weather beast.
    expect(cal.badgeFor(AMEN_STATS)).toBe('Community: Cold Weather Beast');
    // Spicebomb: winter share .42, longevity 3.54 / sillage 2.5 -> winter king.
    expect(cal.badgeFor(SPICEBOMB_STATS)).toBe('Community: Winter King');
  });

  it('fall-dominant bottle never keeps High Heat King (summer must top fall too)', () => {
    const cal = calWith([entry('Autumn Blend', 'Test House', ['high_heat_king'])]);
    const badge = cal.badgeFor({
      brand: 'Test House', name: 'Autumn Blend',
      winter: 300, spring: 100, summer: 500, autumn: 900,
      longevity: 3.0, sillage: 2.6,
      accords: [{ name: 'citrus', score: 100 }],
    });
    expect(badge).toBeNull();
  });

  it('Hawas Ice renders High Heat King (summer-dominant synth beats curated beast_mode)', () => {
    const cal = calWith([BOTTLE]);
    const badge = cal.badgeFor(HAWAS_STATS);
    // Summer 6355 is top season (share .405), longevity 3.81 strong -> High Heat King.
    expect(badge).toBe('Community: High Heat King');
    expect(badge).not.toContain('Winter');
  });

  it('Liquid Brun renders Winter King (winter-dominant synth, sillage below beast band)', () => {
    const cal = calWith([entry('Liquid Brun', 'French Avenue', ['beast_mode'])]);
    const badge = cal.badgeFor({
      brand: 'French Avenue', name: 'Liquid Brun',
      winter: 10854, spring: 2442, summer: 873, autumn: 8762,
      longevity: 3.8602, sillage: 2.6896,
      accords: [
        { name: 'sweet', score: 100 }, { name: 'warm spicy', score: 97 }, { name: 'vanilla', score: 95 },
      ],
    });
    expect(badge).toBe('Community: Winter King');
  });

  it('versatile synth: clean moderate bottle is Office Safe, strong non-clean is All-Season Staple', () => {
    const cal = calWith([]);
    expect(
      cal.badgeFor({
        brand: 'X', name: 'Clean Versatile',
        winter: 100, spring: 300, summer: 350, autumn: 250,
        longevity: 3.0, sillage: 2.4,
        accords: [{ name: 'citrus', score: 100 }, { name: 'musky', score: 60 }],
      }),
    ).toBe('Community: Office Safe');
    expect(
      cal.badgeFor({
        brand: 'X', name: 'Amber Versatile',
        winter: 300, spring: 300, summer: 200, autumn: 200,
        longevity: 3.4, sillage: 3.4,
        accords: [{ name: 'amber', score: 100 }],
      }),
    ).toBe('Community: All-Season Staple');
    // Insufficient stats (no votes, no entry) stays blank.
    expect(cal.badgeFor({ brand: 'X', name: 'Unknown' })).toBeNull();
  });

  it('positive control: summer-dominant fresh bottle renders High Heat King when strong, else Summer Fresh', () => {
    const cal = calWith([entry('Summer Splash', 'Test House', ['high_heat_king'])]);
    const base = {
      brand: 'Test House', name: 'Summer Splash',
      winter: 100, spring: 200, summer: 900, autumn: 100,
      accords: [{ name: 'citrus', score: 100 }, { name: 'fruity', score: 80 }],
    };
    expect(cal.badgeFor({ ...base, longevity: 4.1, sillage: 3.0 })).toBe('Community: High Heat King');
    expect(cal.badgeFor({ ...base, longevity: 3.0, sillage: 2.6 })).toBe('Community: Summer Fresh');
  });
});

// Re-exported here only to keep the import above tree-shake honest in tests.
export const __calibrationClass = CommunityCalibration;
