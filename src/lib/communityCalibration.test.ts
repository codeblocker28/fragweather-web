import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  EXPECTED_SHA256,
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

  it('comboFor archetype overlap needs >=2 tokens per side', () => {
    const hit = cal.comboFor(
      { brand: 'Z', name: 'Z1', accords: [{ name: 'pineapple', score: 100 }, { name: 'birch', score: 90 }] },
      { brand: 'Z', name: 'Z2', accords: [{ name: 'saffron', score: 100 }, { name: 'ambergris', score: 80 }] },
    );
    // ambergris -> amber token; base {pineapple,birch} vs {pineapple,birch,smoky}=2 OK;
    // top {saffron,amber} vs {saffron,amber,sweet}=2 OK
    expect(hit?.synergyBoost).toBe(12);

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

// Re-exported here only to keep the import above tree-shake honest in tests.
export const __calibrationClass = CommunityCalibration;
