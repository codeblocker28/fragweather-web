/**
 * TypeScript port of the Android suitability engine
 * (C:/Projects/FragWeather/app/.../scoring/ScoringEngine.kt) — keep the
 * constants and branch order IDENTICAL to the Kotlin original:
 *
 *   total = 0.40 * seasonal + 0.35 * accordPhysics + 0.25 * projection
 *
 * Pure functions over plain data (no DOM), so they are unit-testable and
 * mirror the Android semantics descriptions asserted on-device.
 */

export type Season = 'WINTER' | 'SPRING' | 'SUMMER' | 'AUTUMN';

export interface WeightedTerm {
  name: string;
  score: number;
}

/** Minimal weather shape the engine reads (subset of the client's Weather). */
export interface WeatherLike {
  apparentTemperatureC: number;
  humidityPercent: number;
  windSpeedKmh: number;
}

/** Minimal catalogue shape the engine reads. */
export interface PerfumeLike {
  /** Optional identity for community-calibration matching (absent => no modifier). */
  name?: string;
  brand?: string;
  winter: number;
  spring: number;
  summer: number;
  autumn: number;
  people: number;
  accords: WeightedTerm[];
}

import type { CommunityCalibration } from './communityCalibration';

export interface ScoreBreakdown {
  total: number;
  seasonal: number;
  accordPhysics: number;
  projection: number;
  season: Season;
  idealTemperatureC: number;
  notes: string[];
}

/** "citrus:100|fresh spicy:47" -> [{name, score}] (source order preserved). */
export function parseWeighted(raw: string | null | undefined): WeightedTerm[] {
  if (!raw) return [];
  const out: WeightedTerm[] = [];
  for (const part of raw.split('|')) {
    if (!part) continue;
    const idx = part.lastIndexOf(':');
    if (idx > 0) {
      const score = parseInt(part.slice(idx + 1), 10);
      out.push({ name: part.slice(0, idx), score: Number.isNaN(score) ? 100 : score });
    } else {
      out.push({ name: part, score: 100 });
    }
  }
  return out;
}

/** Encodes user-picked accords as pipe weights 100, 80, 60, ... (Kotlin parity). */
export function encodeCustomAccords(accords: string[]): string {
  return accords
    .map((a, i) => `${a.trim().toLowerCase()}:${100 - i * 20}`)
    .join('|');
}

export function seasonFor(date: Date = new Date()): Season {
  const m = date.getMonth() + 1;
  if (m === 12 || m === 1 || m === 2) return 'WINTER';
  if (m >= 3 && m <= 5) return 'SPRING';
  if (m >= 6 && m <= 8) return 'SUMMER';
  return 'AUTUMN';
}

const clamp100 = (v: number) => Math.max(0, Math.min(100, Math.round(v)));

export function seasonalScore(p: PerfumeLike, season: Season): number {
  const votes = [p.winter, p.spring, p.summer, p.autumn];
  const total = votes.reduce((a, b) => a + b, 0);
  if (total <= 0 || p.people <= 0) return 50; // neutral: no signal
  const current =
    season === 'WINTER' ? p.winter
    : season === 'SPRING' ? p.spring
    : season === 'SUMMER' ? p.summer
    : p.autumn;
  const share = current / total;
  const best = Math.max(...votes, 1);
  const absolute = Math.min(100, share * 200); // 50% share => 100
  const relative = best > 0 ? (current / best) * 100 : 50;
  return clamp100(0.7 * absolute + 0.3 * relative);
}

/**
 * Ideal RealFeel per accord family — branch ORDER matters (first match
 * wins; e.g. "fresh spicy" hits the fresh branch at 28°C before the
 * woody branch that also lists it). Mirrors Kotlin `when` order exactly.
 */
export function idealForAccord(accord: string): number {
  const has = (...needles: string[]) => needles.some((n) => accord.includes(n));
  if (has('citrus', 'aquatic', 'fresh', 'green', 'marine', 'ozonic', 'herbal')) return 28;
  if (has('fruity', 'tropical', 'melon', 'coconut')) return 26;
  if (has('white floral', 'floral', 'yellow floral', 'violet')) return 22;
  if (has('sweet', 'honey', 'vanilla', 'gourmand', 'caramel')) return 18;
  if (has('woody', 'aromatic', 'lavender', 'sage', 'rosemary', 'spicy', 'aromatic spicy', 'fresh spicy')) return 17;
  if (has('powdery', 'musky', 'musk', 'iris', 'aldehyde', 'clean')) return 16;
  if (has('amber', 'animalic', 'leather', 'tobacco', 'oud', 'patchouli', 'earthy', 'smoky', 'incense', 'balsamic')) return 12;
  return 21;
}

/** Weighted ideal RealFeel (°C) implied by the top-3 accords (22 if none). */
export function idealTemperature(accords: WeightedTerm[]): number {
  const top = accords.slice(0, 3);
  if (top.length === 0) return 22;
  let weighted = 0;
  let weightSum = 0;
  for (const term of top) {
    weighted += idealForAccord(term.name.toLowerCase()) * term.score;
    weightSum += term.score;
  }
  return weightSum > 0 ? weighted / weightSum : 22;
}

export function accordPhysicsScore(apparentC: number, idealC: number): number {
  // 4 points lost per °C away from the accords' ideal RealFeel.
  return clamp100(100 - Math.abs(apparentC - idealC) * 4);
}

/** Humidity / wind projection: starts at 60, adjusted by accord family fit. */
export function projectionScore(
  accords: WeightedTerm[],
  weather: WeatherLike,
): { score: number; notes: string[] } {
  let score = 60;
  const notes: string[] = [];
  const topAccords = accords.slice(0, 3).map((a) => a.name.toLowerCase()).join(' ');
  const has = (...needles: string[]) => needles.some((n) => topAccords.includes(n));
  const isFresh = has('citrus', 'aquatic', 'fresh', 'green', 'marine');
  const isHeavy = has('amber', 'vanilla', 'powdery', 'animalic', 'leather', 'sweet', 'woody');
  const isDelicate = has('floral', 'white floral', 'powdery', 'musky', 'aldehyde');

  if (weather.humidityPercent >= 75) {
    if (isFresh) { score += 18; notes.push('Humid air boosts fresh projection.'); }
    if (isHeavy) { score -= 14; notes.push('High humidity makes heavy accords feel dense.'); }
  } else if (weather.humidityPercent <= 35) {
    if (isHeavy) { score += 10; notes.push('Dry air keeps dense accords wearable.'); }
    if (isFresh) { score -= 8; notes.push('Very dry air flattens fresh top notes quickly.'); }
  } else {
    notes.push(`Mid-range humidity (${weather.humidityPercent}%) — no projection penalty.`);
  }

  if (weather.windSpeedKmh >= 25) {
    if (isHeavy) { score += 16; notes.push('Wind carries woody/amber sillage well today.'); }
    if (isDelicate) { score -= 16; notes.push(`Strong wind (${Math.round(weather.windSpeedKmh)} km/h) strips delicate florals.`); }
  } else if (weather.windSpeedKmh <= 6) {
    if (isDelicate) { score += 12; notes.push('Still air lets soft florals/musks sit close and clean.'); }
    if (isHeavy) { score -= 8; notes.push('Calm air can make heavy accords feel stuffy.'); }
  } else {
    notes.push(`Moderate wind (${Math.round(weather.windSpeedKmh)} km/h) — projection stays balanced.`);
  }
  return { score: clamp100(score), notes };
}

export function score(
  perfume: PerfumeLike,
  weather: WeatherLike,
  date: Date = new Date(),
  calibration: CommunityCalibration | null = null,
  personalBias = 0,
): ScoreBreakdown {
  const season = seasonFor(date);
  const seasonal = seasonalScore(perfume, season);
  const ideal = idealTemperature(perfume.accords);
  const physics = accordPhysicsScore(weather.apparentTemperatureC, ideal);
  const { score: projection, notes } = projectionScore(perfume.accords, weather);

  // Android v1.1.0: bounded community climate modifier + personal wear bias
  // are added AFTER rounding the 40/35/25 blend, then clamped to 0..100.
  const communityMod =
    calibration && perfume.name !== undefined
      ? calibration.climateModifierFor(
          { brand: perfume.brand ?? '', name: perfume.name },
          weather.apparentTemperatureC,
          weather.humidityPercent,
        )
      : 0;
  const total = clamp100(
    Math.round(0.4 * seasonal + 0.35 * physics + 0.25 * projection) + communityMod + personalBias,
  );

  const allNotes = [...notes];
  allNotes.push(
    seasonal >= 70
      ? `Community votes peak in ${season.toLowerCase()} for this one.`
      : seasonal < 40
        ? `Off-season for most voters today (${season}).`
        : `${season} is a reasonable season for this fragrance.`,
  );
  allNotes.push(
    `Main accords sit best near ${Math.round(ideal)}°C RealFeel; today feels like ${Math.round(weather.apparentTemperatureC)}°C.`,
  );
  if (communityMod !== 0) {
    allNotes.push(
      `Community calibration adjusts this bottle by ${communityMod > 0 ? '+' : ''}${communityMod} for today's air.`,
    );
  }
  if (personalBias !== 0) {
    allNotes.push(`Your wear history adjusts this by ${personalBias > 0 ? '+' : ''}${personalBias}.`);
  }
  return { total, seasonal, accordPhysics: physics, projection, season, idealTemperatureC: ideal, notes: allNotes };
}

export interface WardrobeLike {
  perfumeId: number; // 0 = custom bottle
  name: string;
  brand: string;
  customAccords: string; // pipe-weighted, '' for catalogue bottles
  primarySeason: string; // ALL_SEASON | WINTER | SPRING | SUMMER | FALL
}

/**
 * Same 40/35/25 engine for wardrobe bottles. Custom bottles score from a
 * synthetic row: primary season 100 votes vs 10 each other season
 * (ALL_SEASON -> 25/25/25/25), people=100.
 */
export function scoreWardrobe(
  item: WardrobeLike,
  cataloguePerfume: PerfumeLike | null,
  weather: WeatherLike,
  date: Date = new Date(),
  calibration: CommunityCalibration | null = null,
  personalBias = 0,
): ScoreBreakdown {
  const useCustom = item.customAccords.trim() !== '' || cataloguePerfume === null;
  if (!useCustom) return score(cataloguePerfume, weather, date, calibration, personalBias);
  const s = item.primarySeason.toUpperCase();
  const votes =
    s === 'WINTER' ? [100, 10, 10, 10]
    : s === 'SPRING' ? [10, 100, 10, 10]
    : s === 'SUMMER' ? [10, 10, 100, 10]
    : s === 'FALL' || s === 'AUTUMN' ? [10, 10, 10, 100]
    : [25, 25, 25, 25]; // ALL_SEASON
  const synthetic: PerfumeLike = {
    name: item.name,
    brand: item.brand,
    winter: votes[0], spring: votes[1], summer: votes[2], autumn: votes[3],
    people: 100,
    accords: parseWeighted(item.customAccords.trim() !== '' ? item.customAccords : 'aromatic:100'),
  };
  return score(synthetic, weather, date, calibration, personalBias);
}

/** Note chips recommended purely from current conditions (home hero). */
export function recommendedNotes(weather: WeatherLike): string[] {
  const apparent = weather.apparentTemperatureC;
  const base =
    apparent >= 30 ? ['Citrus', 'Bergamot', 'Aquatic', 'Green Notes', 'Mint']
    : apparent >= 23 ? ['Fresh Spicy', 'Fruity', 'White Floral', 'Bergamot']
    : apparent >= 16 ? ['Woody', 'Aromatic', 'Floral', 'Lavender']
    : ['Amber', 'Vanilla', 'Spicy', 'Leather', 'Woody'];
  const extra: string[] = [];
  if (weather.humidityPercent >= 75 && !base.includes('Aquatic')) extra.push('Aquatic');
  if (weather.humidityPercent <= 35 && !base.includes('Powdery')) extra.push('Powdery');
  if (weather.windSpeedKmh >= 25 && !base.includes('Woody')) extra.push('Woody');
  return [...new Set([...base, ...extra])].slice(0, 6);
}

// ---------------------------------------------------------------------------
// Mood filters (Home pill bar) — port of MoodFilter in HomeScreen.kt.
// Predicates read the bottle's top accord terms (lowercase) + today's score.
// ---------------------------------------------------------------------------

export type MoodFilterId = 'ALL' | 'HOT_HUMID' | 'FRESH' | 'WOODY' | 'ATTARS' | 'EVENING';

export const MOOD_FILTERS: { id: MoodFilterId; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'HOT_HUMID', label: 'Hot & Humid' },
  { id: 'FRESH', label: 'Fresh' },
  { id: 'WOODY', label: 'Woody' },
  { id: 'ATTARS', label: 'Attars' },
  { id: 'EVENING', label: 'Evening' },
];

export interface MoodSubject {
  accordTerms: string[]; // top accord names, lowercase
  accordPhysics: number; // today's physics component (0 if unscored)
  format: string; // 'SPRAY' | 'ATTAR'
}

export function moodMatches(mood: MoodFilterId, s: MoodSubject, weather: WeatherLike | null): boolean {
  const anyTerm = (...keys: string[]) => s.accordTerms.some((t) => keys.some((k) => t.includes(k)));
  switch (mood) {
    case 'ALL':
      return true;
    case 'HOT_HUMID':
      return weather !== null && weather.apparentTemperatureC >= 25 && s.accordPhysics >= 60;
    case 'FRESH':
      return anyTerm('fresh', 'aquatic', 'citrus', 'green', 'fruity');
    case 'WOODY':
      return anyTerm('woody', 'oud', 'cedar', 'sandal', 'vetiver');
    case 'ATTARS':
      return s.format === 'ATTAR';
    case 'EVENING':
      return anyTerm('amber', 'vanilla', 'oud', 'leather', 'spicy', 'tobacco', 'coffee', 'smoky');
  }
}
