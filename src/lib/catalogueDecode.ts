import type { WeightedTerm } from './scoring';

/**
 * Decoders for the slim web catalogue (scripts/prepare_web_db.py).
 * Pure functions shared by the catalogue Web Worker and (Phase 2) tests.
 *
 * Encodings (pipe-joined, source order):
 *  - accords:  "termId:weight|termId:weight|..." (top 6, with weights)
 *  - notes_*:  "termId|termId|..."               (names only)
 *  - perfumers:"termId|termId|..."               (names only)
 *  - ratings stored scaled: rating_x100, *_x10   (decode /100, /10)
 */
export interface WebPerfume {
  id: number;
  name: string;
  brand: string;
  attarCtx: boolean;
  gender: string;
  year: number | null;
  rating: number;
  voteCount: number;
  longevity: number;
  sillage: number;
  priceValue: number;
  /** Community season votes (Android `communitySeasons` naming). */
  communitySeasons: { winter: number; spring: number; summer: number; autumn: number };
  // Flat aliases so WebPerfume structurally satisfies scoring.PerfumeLike.
  winter: number;
  spring: number;
  summer: number;
  autumn: number;
  people: number;
  day: number;
  night: number;
  accords: WeightedTerm[];
  notesTop: string[];
  notesMiddle: string[];
  notesBase: string[];
  perfumer: string[];
}

export interface SearchHit {
  id: number;
  name: string;
  brand: string;
  year: number | null;
  rating: number;
  voteCount: number;
  accords: WeightedTerm[]; // top-3 decoded (what scoring/moods read)
  /** Season votes + people so clients can score “…% today” without a detail fetch. */
  winter: number;
  spring: number;
  summer: number;
  autumn: number;
  people: number;
  longevity: number;
  sillage: number;
  day: number;
  night: number;
}

export function decodeAccords(encoded: string, terms: Map<number, string>): WeightedTerm[] {
  if (!encoded) return [];
  return encoded.split('|').map((p) => {
    const [id, w] = p.split(':');
    return { name: terms.get(parseInt(id, 10)) ?? '?', score: parseInt(w ?? '100', 10) || 100 };
  });
}

export function decodeNotes(encoded: string, terms: Map<number, string>): string[] {
  if (!encoded) return [];
  return encoded.split('|').map((p) => terms.get(parseInt(p, 10)) ?? '?');
}

// ---------------------------------------------------------------------------
// Catalogue payload + query safety guards (pure, unit-tested)
// ---------------------------------------------------------------------------

/** Shipped payload is ~9.6 MB gz / ~20.5 MB raw; these caps allow headroom only. */
export const MAX_GZ_BYTES = 16 * 1024 * 1024;
export const MAX_DB_BYTES = 32 * 1024 * 1024;

const FTS_STOP_WORDS = new Set(['or', 'and', 'not', 'near']);

/** Strip FTS operators/quotes; keep only safe [a-z0-9] tokens. */
export function sanitizeQuery(query: string): string[] {
  return String(query ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 0 && !FTS_STOP_WORDS.has(t))
    .slice(0, 8);
}

/** FTS4 prefix-match expression built from sanitized tokens only. */
export function buildFtsMatch(tokens: string[]): string {
  return tokens.map((t) => `${t}*`).join(' AND ');
}

/** Escape LIKE wildcards so user text matches literally (use with ESCAPE '\\'). */
export function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function hasGzipMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

export function hasSqliteHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 16) return false;
  return String.fromCharCode(...bytes.slice(0, 15)) === 'SQLite format 3';
}

/** Read a byte stream with a hard upper bound; throws when the cap is exceeded. */
export async function readStreamCapped(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new Error(`payload exceeded ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

/** Read a fetch Response with a hard size cap (checks Content-Length first). */
export async function readResponseCapped(res: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error(`payload exceeded ${maxBytes} bytes`);
  }
  if (res.body) return readStreamCapped(res.body, maxBytes);
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength > maxBytes) throw new Error(`payload exceeded ${maxBytes} bytes`);
  return buf;
}

/** Inflate gzip bytes with a hard output cap; corrupted/truncated input fails cleanly. */
export async function decompressGzipCapped(bytes: Uint8Array, maxBytes: number): Promise<Uint8Array> {
  if (!hasGzipMagic(bytes)) throw new Error('payload is not gzip');
  if (typeof DecompressionStream === 'undefined') throw new Error('gzip decompression unsupported');
  try {
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
    return await readStreamCapped(stream, maxBytes);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.startsWith('payload exceeded')) throw err;
    throw new Error('gzip payload is corrupted or truncated');
  }
}

type Row = Record<string, unknown>;

export function rowToPerfume(row: Row, terms: Map<number, string>): WebPerfume {
  const winter = row.winter as number;
  const spring = row.spring as number;
  const summer = row.summer as number;
  const autumn = row.autumn as number;
  return {
    id: row.id as number,
    name: row.name as string,
    brand: row.brand as string,
    attarCtx: (row.attar_ctx as number) === 1,
    gender: row.gender as string,
    year: (row.year as number | null) ?? null,
    rating: (row.rating_x100 as number) / 100,
    voteCount: row.vote_count as number,
    longevity: (row.longevity_avg as number) ?? ((row.longevity_x10 as number) ?? 0) / 10,
    sillage: (row.sillage_avg as number) ?? ((row.sillage_x10 as number) ?? 0) / 10,
    priceValue: (row.price_value_x10 as number) / 10,
    communitySeasons: { winter, spring, summer, autumn },
    winter,
    spring,
    summer,
    autumn,
    people: row.people as number,
    day: (row.day as number) ?? 0,
    night: (row.night as number) ?? 0,
    accords: decodeAccords(row.accords as string, terms),
    notesTop: decodeNotes(row.notes_top as string, terms),
    notesMiddle: decodeNotes(row.notes_middle as string, terms),
    notesBase: decodeNotes(row.notes_base as string, terms),
    perfumer: decodeNotes((row.perfumers as string) ?? '', terms),
  };
}
