import { beforeEach, describe, expect, it, vi } from 'vitest';

const { add, transaction } = vi.hoisted(() => ({
  add: vi.fn().mockResolvedValue(1),
  transaction: vi.fn(
    async (_mode: string, _table: unknown, fn: () => Promise<void>) => fn(),
  ),
}));

vi.mock('./dexieDb', () => ({
  db: { wardrobe: { add }, transaction },
}));

import { importWardrobeJSON } from './wardrobe';

beforeEach(() => {
  add.mockClear();
  transaction.mockClear();
});

describe('importWardrobeJSON hardening', () => {
  it('accepts valid items and clamps field lengths / strips control chars', async () => {
    const res = await importWardrobeJSON(
      JSON.stringify({
        items: [
          {
            perfumeId: 1,
            name: `  ${'N'.repeat(500)}\u0000  `,
            brand: 'B'.repeat(500),
            format: 'SPRAY',
            concentration: 'C'.repeat(500),
            customAccords: 'citrus:100|'.repeat(200),
            sizeMl: 50,
            primarySeason: 'WINTER',
            addedAt: 123,
          },
        ],
      }),
    );
    expect(res.imported).toBe(1);
    const stored = add.mock.calls[0][0];
    expect(stored.name).toHaveLength(120);
    expect(stored.name).not.toContain('\u0000');
    expect(stored.brand).toHaveLength(80);
    expect(stored.concentration).toHaveLength(32);
    expect(stored.customAccords.length).toBeLessThanOrEqual(512);
  });

  it('skips invalid rows and never copies prototype-pollution keys', async () => {
    const payload = `{"items":[
      {"perfumeId":0,"name":"<img src=x onerror=alert(1)>","__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}},
      {"perfumeId":-1,"name":"bad id"},
      {"perfumeId":1,"name":""}
    ]}`;
    const res = await importWardrobeJSON(payload);
    expect(res.imported).toBe(1);
    expect(res.skipped).toBe(2);
    const stored = add.mock.calls[0][0];
    expect(stored.name).toBe('<img src=x onerror=alert(1)>');
    expect(Object.prototype.hasOwnProperty.call(stored, '__proto__')).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('rejects oversized files and excessive item counts', async () => {
    await expect(importWardrobeJSON('x'.repeat(2 * 1024 * 1024 + 1))).rejects.toThrow(/too large/);
    const many = JSON.stringify(
      Array.from({ length: 5001 }, (_, i) => ({ perfumeId: i, name: 'x' })),
    );
    await expect(importWardrobeJSON(many)).rejects.toThrow(/too many items/);
    await expect(importWardrobeJSON('not json')).rejects.toThrow(/not valid JSON/);
  });
});
