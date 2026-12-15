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
