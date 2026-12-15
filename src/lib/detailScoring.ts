import { blendedTotal, occasionFit, type OccasionFitResult, type OccasionId } from './occasion';
import {
  score,
  scoreWardrobe,
  type PerfumeLike,
  type ScoreBreakdown,
  type WardrobeLike,
  type WeatherLike,
} from './scoring';
import type { CommunityCalibration } from './communityCalibration';

/**
 * The single suitability pipeline behind every Detail modal surface
 * (Catalogue, Studio Best Match, Runner-Up shelf, Wardrobe, custom).
 * Catalogue and custom bottles both flow through here:
 *
 *   baseScore            = weather suitability incl. community
 *                          calibration + wear-feedback bias (scoring.ts)
 *   occasionDelta        = blendedTotal(baseScore, fit) - baseScore
 *   occasionAdjustedScore= baseScore + occasionDelta   (ring + subtitle)
 *
 * The ring number, SVG arc, and "Office fit −7 pts · …" subtitle all bind
 * to `occasionAdjustedScore` — never to the raw base score.
 */
export interface SuitabilityPerfume extends PerfumeLike {
  longevity: number;
  sillage: number;
  day: number;
  night: number;
}

export interface SuitabilityResult {
  breakdown: ScoreBreakdown;
  /** Weather suitability incl. calibration + wear bias. */
  baseScore: number;
  occasionFit: OccasionFitResult | null;
  /** Signed points the occasion blend adds/removes (−7, +5, …). */
  occasionDelta: number;
  /** Final displayed score: baseScore + occasionDelta (clamped 0..100). */
  occasionAdjustedScore: number;
}

/** Occasion blend delta in points (70% weather + 30% fit, rounded). */
export function computeOccasionDelta(baseScore: number, fit: number): number {
  return blendedTotal(baseScore, fit) - baseScore;
}

export function computeSuitability(input: {
  /** Wardrobe/custom record (custom path) or identity placeholder (catalogue). */
  record: WardrobeLike;
  /** Catalogue perfume when available; null for custom scents. */
  perfume: SuitabilityPerfume | null;
  weather: WeatherLike;
  occasion: OccasionId;
  isAttar: boolean;
  calibration: CommunityCalibration | null;
  personalBias: number;
  date?: Date;
}): SuitabilityResult | null {
  const date = input.date ?? new Date();
  const breakdown = input.perfume
    ? score(input.perfume, input.weather, date, input.calibration, input.personalBias)
    : scoreWardrobe(input.record, null, input.weather, date, input.calibration, input.personalBias);
  const baseScore = breakdown.total;
  const fit =
    input.occasion === 'ALL'
      ? null
      : occasionFit(
          input.occasion,
          input.perfume,
          input.perfume ? input.perfume.accords : scoreWardrobeAccords(input.record),
          input.isAttar,
          input.weather,
        );
  const occasionDelta = fit ? computeOccasionDelta(baseScore, fit.fit) : 0;
  return {
    breakdown,
    baseScore,
    occasionFit: fit,
    occasionDelta,
    occasionAdjustedScore: fit ? blendedTotal(baseScore, fit.fit) : baseScore,
  };
}

function scoreWardrobeAccords(record: WardrobeLike) {
  // Mirrors scoreWardrobe's custom accord parsing without re-scoring.
  const raw = record.customAccords ?? '';
  const out: { name: string; score: number }[] = [];
  for (const part of raw.split('|')) {
    const idx = part.lastIndexOf(':');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const scoreN = Number.parseInt(part.slice(idx + 1), 10);
    if (name && Number.isFinite(scoreN)) out.push({ name, score: scoreN });
  }
  out.sort((a, b) => b.score - a.score);
  return out;
}
