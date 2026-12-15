import { describe, expect, it } from 'vitest';
import {
  MAX_DB_BYTES,
  buildFtsMatch,
  decompressGzipCapped,
  escapeLikePattern,
  hasGzipMagic,
  hasSqliteHeader,
  readResponseCapped,
  readStreamCapped,
  sanitizeQuery,
} from './catalogueDecode';

describe('sanitizeQuery adversarial inputs', () => {
  it('strips SQL/FTS operators, quotes and punctuation', () => {
    expect(sanitizeQuery("' OR 1=1--")).toEqual(['1', '1']);
    expect(sanitizeQuery('"; DROP TABLE perfumes;--')).toEqual(['drop', 'table', 'perfumes']);
    expect(sanitizeQuery('foo* AND bar OR NOT baz')).toEqual(['foo', 'bar', 'baz']);
  });

  it('handles null bytes, RTL marks, emoji, huge strings and proto payloads', () => {
    expect(sanitizeQuery('\u0000\u202E💥')).toEqual([]);
    expect(sanitizeQuery('<img src=x onerror=alert(1)>')).toEqual(['img', 'src', 'x', 'onerror', 'alert', '1']);
    expect(sanitizeQuery('a'.repeat(10_000))).toEqual(['a'.repeat(10_000)]);
    expect(sanitizeQuery('one two three four five six seven eight nine ten')).toHaveLength(8);
    const proto = sanitizeQuery('{"__proto__":{"polluted":true}}');
    for (const t of proto) expect(t).toMatch(/^[a-z0-9]+$/);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('builds safe token-only FTS match expressions', () => {
    expect(buildFtsMatch(['dior', 'sauvage'])).toBe('dior* AND sauvage*');
    expect(buildFtsMatch([])).toBe('');
  });
});

describe('LIKE wildcard escaping', () => {
  it('escapes %, _ and backslash', () => {
    expect(escapeLikePattern('50%_\\')).toBe('50\\%\\_\\\\');
    expect(escapeLikePattern('plain')).toBe('plain');
  });
});

describe('catalogue payload guards', () => {
  it('detects gzip magic and SQLite header', () => {
    expect(hasGzipMagic(new Uint8Array([0x1f, 0x8b, 0x08]))).toBe(true);
    expect(hasGzipMagic(new Uint8Array([0x3c, 0x68]))).toBe(false);
    const sqlite = new TextEncoder().encode('SQLite format 3\0rest');
    expect(hasSqliteHeader(sqlite)).toBe(true);
    expect(hasSqliteHeader(new TextEncoder().encode('<html>captive</html>'))).toBe(false);
    expect(hasSqliteHeader(new Uint8Array([1, 2, 3]))).toBe(false);
  });

  it('caps stream reads and rejects oversized payloads', async () => {
    const makeStream = (parts: Uint8Array[]) =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const p of parts) controller.enqueue(p);
          controller.close();
        },
      });
    const ok = await readStreamCapped(makeStream([new Uint8Array([1, 2]), new Uint8Array([3])]), 3);
    expect([...ok]).toEqual([1, 2, 3]);
    await expect(
      readStreamCapped(makeStream([new Uint8Array(4), new Uint8Array(4)]), 6),
    ).rejects.toThrow(/exceeded/);
  });

  it('rejects responses whose Content-Length exceeds the cap', async () => {
    const res = new Response('1234567890', { headers: { 'Content-Length': '10' } });
    await expect(readResponseCapped(res, 5)).rejects.toThrow(/exceeded/);
  });

  it('decompresses valid gzip within bounds and rejects truncated/oversized gzip', async () => {
    if (typeof CompressionStream === 'undefined' || typeof DecompressionStream === 'undefined') return;
    const plain = new TextEncoder().encode('SQLite format 3\0' + 'x'.repeat(1000));
    const gz = new Uint8Array(
      await new Response(new Blob([plain]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(),
    );
    const out = await decompressGzipCapped(gz, MAX_DB_BYTES);
    expect(out).toEqual(plain);

    await expect(decompressGzipCapped(gz.slice(0, 8), MAX_DB_BYTES)).rejects.toThrow(/corrupted|truncated/);
    await expect(decompressGzipCapped(gz, 10)).rejects.toThrow(/exceeded/);
    await expect(decompressGzipCapped(new Uint8Array([0x3c, 0x68]), MAX_DB_BYTES)).rejects.toThrow(/not gzip/);
  });
});
