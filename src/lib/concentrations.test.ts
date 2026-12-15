import { describe, expect, it } from 'vitest';
import {
  baseKey,
  buildFamilyVariants,
  concentrationLabel,
  isAttarProduct,
  type FamilyRow,
} from './concentrations';

const row = (id: number, name: string, brand = 'Dior', collection = '', attarCtx = false): FamilyRow => ({
  id, name, brand, collection, attarCtx,
});

describe('baseKey (Android parity)', () => {
  it('strips concentration suffixes and years', () => {
    expect(baseKey('Sauvage Eau de Parfum')).toBe('sauvage');
    expect(baseKey('Sauvage EDT')).toBe('sauvage');
    expect(baseKey('Sauvage Parfum')).toBe('sauvage');
    expect(baseKey('Bleu de Chanel Eau de Parfum 2018')).toBe('bleu de chanel');
    expect(baseKey('Club de Nuit Intense Man')).toBe('club de nuit intense man');
    expect(baseKey('Dehn al Oud Attar')).toBe('dehn al oud');
  });
});

describe('isAttarProduct (Android parity)', () => {
  it('detects attar tokens in name/brand/collection', () => {
    expect(isAttarProduct(row(1, 'Dehn Al Oud', 'Alrehab'))).toBe(true);
    expect(isAttarProduct(row(2, 'Mukhallat Shams', 'Ajmal'))).toBe(true);
    expect(isAttarProduct(row(3, 'Sauvage', 'Dior'))).toBe(false);
    expect(isAttarProduct(row(4, 'Royal Muska', 'M. Micallef'))).toBe(false);
    expect(isAttarProduct(row(5, 'Something', 'BrandX', 'Attar Collection'))).toBe(true);
    expect(isAttarProduct(row(6, 'Something', 'BrandX', '', true))).toBe(true);
  });
});

describe('concentrationLabel', () => {
  it('reads explicit markers from names', () => {
    expect(concentrationLabel(row(1, 'Sauvage Eau de Parfum'))).toBe('EDP');
    expect(concentrationLabel(row(2, 'X EDT'))).toBe('EDT');
    expect(concentrationLabel(row(3, 'X Extrait'))).toBe('Extrait');
    expect(concentrationLabel(row(4, 'Liquid Brun', 'French Avenue'))).toBe('EDP'); // unmarked default
  });
  it('labels attar rows by kind', () => {
    expect(concentrationLabel(row(1, 'Dehn Al Oud', 'Alrehab'))).toBe('Pure Oil');
    expect(concentrationLabel(row(2, 'Musk Oil Tahara', 'Surrati'))).toBe('Musk Oil');
    expect(concentrationLabel(row(3, 'Rose Attar', 'X'))).toBe('Attar');
  });
});

describe('buildFamilyVariants', () => {
  it('unlabeled base becomes EDT when siblings say EDP/Parfum', () => {
    const rows = [
      row(1, 'Sauvage'),
      row(2, 'Sauvage Eau de Parfum'),
      row(3, 'Sauvage Parfum'),
      row(4, 'Dior Homme Intense'),
    ];
    const fam = buildFamilyVariants(rows, 1);
    expect(fam.map((v) => [v.id, v.label])).toEqual([
      [1, 'EDT'],
      [2, 'EDP'],
      [3, 'Parfum'],
    ]);
  });

  it('keeps EDP default with no explicit siblings; excludes other brands', () => {
    const rows = [row(1, 'Liquid Brun', 'French Avenue'), row(2, 'Liquid Brun', 'Other House')];
    const fam = buildFamilyVariants(rows, 1);
    expect(fam).toHaveLength(1);
    expect(fam[0].label).toBe('EDP');
    expect(fam[0].isAttar).toBe(false);
  });

  it('fixed-EDP bottle (Hawas Ice) exposes only EDP — no bogus EDT/Parfum/Extrait/Elixir/Cologne', () => {
    const fam = buildFamilyVariants([row(89050, 'Hawas Ice', 'Rasasi')], 89050);
    expect(fam.map((v) => v.label)).toEqual(['EDP']);
    expect(fam.every((v) => !v.isAttar)).toBe(true);
  });

  it('marks attar variants and sorts sprays before attars', () => {
    const rows = [
      row(2, 'Dehn Al Oud', 'Alrehab', '', true),
      row(1, 'Dehn Al Oud', 'Alrehab', '', true),
    ];
    const fam = buildFamilyVariants(rows, 1);
    expect(fam.every((v) => v.isAttar)).toBe(true);
    expect(fam.map((v) => v.label)).toEqual(['Pure Oil', 'Pure Oil']);
  });
});
