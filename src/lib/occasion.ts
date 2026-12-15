import type { WeightedTerm } from './scoring';

/**
 * TypeScript port of Android `Occasion.kt` (v1.1.0) — occasion fit on top
 * of the 40/35/25 weather score:
 *
 *   displayed = round(0.70 * weatherTotal + 0.30 * occasionFit) clamp 0..100
 *
 * With ALL selected the plain weather score is shown unchanged. Fit is
 * derived only from catalogue metadata (sillage/longevity averages,
 * day/night votes, main accords) + wardrobe format + live weather.
 * String copy (tips/reasons) is kept verbatim from Android for parity.
 */
export type OccasionId = 'ALL' | 'OFFICE' | 'CLASS' | 'DATE' | 'PARTY';

export const OCCASIONS: { id: OccasionId; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'OFFICE', label: 'Office' },
  { id: 'CLASS', label: 'Class' },
  { id: 'DATE', label: 'Date' },
  { id: 'PARTY', label: 'Party' },
];

export interface OccasionFitResult {
  fit: number;
  tip: string;
  reason: string;
}

/** Metadata the fit reads (null perfume = custom bottle: components skip neutrally). */
export interface OccasionPerfume {
  sillage: number;
  longevity: number;
  day: number;
  night: number;
}

export interface OccasionWeather {
  windSpeedKmh: number;
}

/** 70% weather suitability + 30% occasion fit, clamped 0..100. */
export function blendedTotal(weatherTotal: number, fit: number): number {
  return Math.max(0, Math.min(100, Math.round(0.7 * weatherTotal + 0.3 * fit)));
}

/** Android delta sign format: +7 / −7 (U+2212) / ±0. */
export function formatDelta(delta: number): string {
  if (delta > 0) return `+${delta}`;
  if (delta < 0) return `−${-delta}`;
  return '±0';
}

/**
 * Detail subtitle, Android format:
 * "Office fit −7 pts · soft 2.7/5 sillage keeps it office-close"
 * (ALL is handled by callers showing "Balanced across occasions").
 */
export function occasionSubtitle(label: string, delta: number, reason: string): string {
  const base = `${label} fit ${formatDelta(delta)} pts`;
  return reason ? `${base} · ${reason}` : base;
}

/**
 * Runner-up shelf sub-label: live occasion delta when an occasion is
 * active, otherwise the bottle's real top accord (never a hardcoded term).
 */
export function subLabelForCard(occasionLabel: string | null, occasionDelta: number, topAccord: string): string {
  if (occasionLabel) return `${occasionLabel} ${formatDelta(occasionDelta)}`;
  const cap = topAccord ? topAccord.charAt(0).toUpperCase() + topAccord.slice(1) : '';
  return cap ? `Top accord · ${cap}` : '';
}

/**
 * Right-end label above the runner-up suitability bar: the same
 * occasion-adjusted percentage the bar itself renders (never the top
 * accord's raw weight, which read as a misleading "100").
 */
export function suitabilityBarLabel(displayTotal: number | null): string {
  return displayTotal !== null ? `${displayTotal}%` : '—';
}

export function occasionFit(
  occasion: OccasionId,
  perfume: OccasionPerfume | null,
  accords: WeightedTerm[],
  isAttar: boolean,
  weather: OccasionWeather,
): OccasionFitResult {
  if (occasion === 'ALL') return { fit: 50, tip: '', reason: '' };

  let score = 50.0;
  const sillage = perfume?.sillage ?? 0;
  const longevity = perfume?.longevity ?? 0;
  const hasSillage = sillage > 0;
  const hasLongevity = longevity > 0;
  const dayTotal = (perfume?.day ?? 0) + (perfume?.night ?? 0);
  const dayShare = dayTotal > 0 && perfume ? perfume.day / dayTotal : null;
  const nightShare = dayShare !== null ? 1 - dayShare : null;

  const topTerms = accords.slice(0, 4).map((a) => a.name.toLowerCase()).join(' ');
  const anyTerm = (...keys: string[]) => keys.some((k) => topTerms.includes(k));
  const top1 = (accords[0]?.name ?? '').toLowerCase();
  const top2 = accords.slice(0, 2).map((a) => a.name.toLowerCase()).join(' ');

  switch (occasion) {
    case 'OFFICE': {
      if (hasSillage) {
        score += sillage <= 2.0 ? 16 : sillage <= 2.8 ? 12 : sillage <= 3.5 ? -8 : -18;
      }
      if (anyTerm('citrus', 'aquatic', 'green', 'aromatic', 'powdery', 'musky', 'clean')) score += 8;
      if (anyTerm('oud', 'amber', 'smoky', 'animalic', 'boozy')) score -= 12;
      if (dayShare !== null) score += dayShare >= 0.55 ? 8 : dayShare <= 0.4 ? -8 : 0;
      if (isAttar) score -= 6;
      if (weather.windSpeedKmh >= 25 && hasSillage && sillage > 3.5) score -= 6;
      break;
    }
    case 'CLASS': {
      if (hasSillage) {
        score += sillage >= 2.2 && sillage <= 3.4 ? 14 : sillage < 2.2 ? -8 : -12;
      }
      if (hasLongevity) score += longevity >= 3.5 ? 8 : longevity < 2.5 ? -6 : 0;
      if (anyTerm('fresh', 'fruity', 'aromatic', 'citrus', 'woody')) score += 8;
      if (anyTerm('smoky', 'animalic', 'amber', 'leather')) score -= 12;
      if (dayShare !== null) score += dayShare >= 0.55 ? 8 : dayShare <= 0.4 ? -6 : 0;
      if (isAttar) score -= 3;
      break;
    }
    case 'DATE': {
      if (hasSillage) {
        score += sillage >= 2.3 && sillage <= 3.5 ? 12 : sillage < 2.3 ? -6 : -14;
      }
      if (hasLongevity) {
        score += longevity >= 3.8 ? 12 : longevity >= 3.2 ? 6 : longevity < 2.5 ? -6 : 0;
      }
      if (anyTerm('vanilla', 'amber', 'spicy', 'powdery', 'iris', 'woody', 'musk')) score += 10;
      if (nightShare !== null) score += nightShare >= 0.55 ? 10 : nightShare <= 0.4 ? -8 : 0;
      if (top2.includes('animalic') || top2.includes('smoky')) score -= 12;
      if (isAttar) score += 6;
      break;
    }
    case 'PARTY': {
      if (hasSillage) {
        score += sillage >= 3.2 ? 16 : sillage >= 2.8 ? 6 : sillage < 2.2 ? -16 : 0;
      }
      if (hasLongevity && longevity >= 3.2) score += 6;
      if (anyTerm('sweet', 'amber', 'leather', 'oud', 'tobacco', 'spicy')) score += 10;
      if (nightShare !== null) score += nightShare >= 0.55 ? 10 : nightShare <= 0.4 ? -6 : 0;
      if (hasSillage && sillage < 2.5 && (top1.includes('citrus') || top1.includes('aquatic'))) score -= 14;
      if (isAttar) score += 2;
      break;
    }
  }

  const fit = Math.max(0, Math.min(100, Math.round(score)));
  const { reason, tip } = explain(occasion, perfume, accords, isAttar);
  return { fit, tip, reason };
}

/** Fragrance-specific explanation (reason + tip), ported verbatim from Android. */
function explain(
  occasion: OccasionId,
  perfume: OccasionPerfume | null,
  accords: WeightedTerm[],
  isAttar: boolean,
): { reason: string; tip: string } {
  void isAttar;
  const sillage = perfume?.sillage ?? 0;
  const longevity = perfume?.longevity ?? 0;
  const fmt = (v: number) => v.toFixed(1);
  const silTxt = sillage > 0 ? `${fmt(sillage)}/5 sillage` : 'unrated sillage';
  const lonTxt = longevity > 0 ? `${fmt(longevity)}/5 longevity` : 'unrated longevity';
  const dayTotal = (perfume?.day ?? 0) + (perfume?.night ?? 0);
  const dayPct = dayTotal > 0 && perfume ? Math.round((perfume.day * 100) / dayTotal) : null;
  const nightPct = dayPct !== null ? 100 - dayPct : null;
  const dayTxt = dayPct !== null ? `${dayPct}% Day – ${nightPct}% Night` : 'day/night unrated';
  const topAccords = accords.slice(0, 3).map((a) => a.name.toLowerCase()).join(', ');
  const top1 = (accords[0]?.name ?? '').toLowerCase();
  const topTerms = accords.slice(0, 4).map((a) => a.name.toLowerCase()).join(' ');
  const any = (...keys: string[]) => keys.some((k) => topTerms.includes(k));

  switch (occasion) {
    case 'ALL':
      return { reason: '', tip: '' };
    case 'OFFICE':
      if (sillage > 3.5)
        return {
          reason: `strong ${silTxt} fills a room`,
          tip: `For office hours, ${silTxt} projects far for close quarters — ${dayTxt}.`,
        };
      if (any('oud', 'amber', 'smoky', 'animalic', 'boozy'))
        return {
          reason: `heavy ${top1} character reads strong indoors`,
          tip: `Heavy accords like ${topAccords} can overwhelm the office — ${dayTxt} balance matters.`,
        };
      if (dayPct !== null && dayPct >= 55)
        return {
          reason: `clean daytime balance at ${dayPct}% Day`,
          tip: `A daytime-leaning scent (${dayTxt}) with ${silTxt} — non-overpowering reach for Office.`,
        };
      if (sillage > 0)
        return {
          reason: `soft ${silTxt} keeps it office-close`,
          tip: `Soft projection (${silTxt}) with ${topAccords} — subtle for Office.`,
        };
      return {
        reason: 'office-close wear',
        tip: `Unrated projection — wear it close for Office (${dayTxt}).`,
      };
    case 'CLASS':
      if ((nightPct !== null && nightPct >= 60) || any('smoky', 'animalic', 'leather', 'oud'))
        return {
          reason: 'heavy evening accords feel strong for daytime class',
          tip: `Evening-leaning accords (${topAccords}, ${dayTxt}) can feel strong in daytime class — ${silTxt}.`,
        };
      if (sillage > 3.4)
        return {
          reason: `strong ${silTxt} dominates a classroom`,
          tip: `Strong ${silTxt} may dominate class settings — ${dayTxt}.`,
        };
      if (longevity > 0 && longevity < 2.5)
        return {
          reason: `short ${lonTxt} fades before evening`,
          tip: `Short ${lonTxt} — may fade through a full class day (${dayTxt}).`,
        };
      if (dayPct !== null && dayPct >= 55)
        return {
          reason: `versatile daytime balance (${dayPct}% Day)`,
          tip: `Daytime-balanced (${dayTxt}) with ${silTxt} — versatile for Class.`,
        };
      return {
        reason: 'balanced all-day wear',
        tip: `Balanced ${silTxt} and ${lonTxt} for Class (${dayTxt}).`,
      };
    case 'DATE':
      if (sillage > 3.5)
        return {
          reason: `loud ${silTxt} overpowers close settings`,
          tip: `High ${silTxt} can overpower a close date setting — ${dayTxt}.`,
        };
      if (any('vanilla', 'amber', 'spicy', 'powdery', 'iris', 'woody', 'musk') && (nightPct === null || nightPct >= 45))
        return {
          reason: `warm ${top1} character, evening-leaning`,
          tip: `Warm, inviting accords (${topAccords}) with ${dayTxt} — made for dates.`,
        };
      if (longevity > 0 && longevity < 2.5)
        return {
          reason: `short ${lonTxt} may fade mid-date`,
          tip: `Short ${lonTxt} — apply fresh before dinner (${dayTxt}).`,
        };
      return {
        reason: `intimate ${silTxt} suits close settings`,
        tip: `Intimate ${silTxt} with ${topAccords} — warm & close for dates (${dayTxt}).`,
      };
    case 'PARTY':
      if (sillage > 0 && sillage < 2.5)
        return {
          reason: `soft ${silTxt} fades fast in a crowd`,
          tip: `Soft ${silTxt} may not cut through noisy, crowded spaces — ${dayTxt}.`,
        };
      if (sillage >= 3.2)
        return {
          reason: `bold ${silTxt} carries through noise`,
          tip: `Bold ${silTxt} with ${topAccords} — projects through a crowd (${dayTxt}).`,
        };
      if (nightPct !== null && nightPct < 40)
        return {
          reason: `daytime-leaning (${dayPct}% Day) in a night setting`,
          tip: `Daytime-leaning profile (${dayTxt}) — soft ${silTxt} for late nights.`,
        };
      if (longevity > 0 && longevity < 2.5)
        return {
          reason: `short ${lonTxt} won't last the night`,
          tip: `Short ${lonTxt} against a long party night (${dayTxt}).`,
        };
      return {
        reason: 'holds up for late nights',
        tip: `Steady ${silTxt} and ${lonTxt} — holds up for Party nights (${dayTxt}).`,
      };
  }
}
