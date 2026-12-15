import { score as suitabilityScore, type WeightedTerm } from './scoring';
import type { CommunityCalibration } from './communityCalibration';

/**
 * TypeScript port of Android `LayeringEngine.kt` (v1.1.0) — deterministic,
 * local-only pairing analysis. Same constants, same warning copy, same
 * verdict thresholds: the same pair + weather yields the same result.
 *
 * Convention: `base` is worn first (heavier/longer-lasting or attar/oil),
 * `top` is layered on top (brighter/lighter spray).
 *
 * Web adaptation: catalogue note weights were dropped in the slim web DB,
 * so note names carry a nominal score of 20 in term maps (Android uses
 * real note scores; 20 keeps fresh/deep strengths in Android-realistic
 * ranges instead of saturating the 35/60 thresholds at 100). Accords
 * keep real weights.
 */
export interface LayeringPerfume {
  /** Catalogue row id when sourced from the DB (family-variant lookups). */
  id?: number;
  name: string;
  brand: string;
  accords: WeightedTerm[];
  notesTop: Array<WeightedTerm | string>;
  notesMiddle: Array<WeightedTerm | string>;
  notesBase: Array<WeightedTerm | string>;
  longevity: number; // 0..5 avg (0 = unknown -> effective defaults apply)
  sillage: number;
  // Season votes + voter count when sourced from the catalogue
  // (individual weather-suitability scores for Today's Air Fit).
  winter?: number;
  spring?: number;
  summer?: number;
  autumn?: number;
  people?: number;
}

export type WardrobeFormatName = 'SPRAY' | 'ATTAR';

export interface LayeringScent {
  perfume: LayeringPerfume;
  format: WardrobeFormatName;
  concentration: string;
}

export function scentDisplayName(s: LayeringScent): string {
  return [s.perfume.name, s.concentration.trim()].filter((x) => x.trim() !== '').join(' ');
}

const ATTAR_TOKENS = new Set(['attar', 'oil', 'mukhallat', 'dehn', 'dehnal']);

/** Perfume.isAttarProduct port (name+brand tokens; web rows have no collection). */
export function isAttarProduct(p: { name: string; brand: string }): boolean {
  const tokens = new Set(`${p.name} ${p.brand}`.toLowerCase().split(/[^a-z0-9]+/));
  return [...ATTAR_TOKENS].some((t) => tokens.has(t));
}

/** ConcentrationFamily.label port (explicit marker, else EDP default). */
export function concentrationLabel(p: { name: string; brand: string }): string {
  const n = p.name.toLowerCase();
  if (isAttarProduct(p)) {
    const tokens = new Set(n.split(/[^a-z0-9]+/));
    if (tokens.has('musk') && tokens.has('oil')) return 'Musk Oil';
    if (tokens.has('attar') && !tokens.has('oil') && !tokens.has('dehn') && !tokens.has('mukhallat')) return 'Attar';
    return 'Pure Oil';
  }
  if (n.includes('extrait')) return 'Extrait';
  if (n.includes('elixir')) return 'Elixir';
  if (n.includes('eau de toilette') || /\bedt\b/.test(n)) return 'EDT';
  if (n.includes('eau de parfum') || /\bedp\b/.test(n)) return 'EDP';
  if (n.includes('parfum')) return 'Parfum';
  if (n.includes('cologne')) return 'Cologne';
  return 'EDP';
}

export function layeringScentFromPerfume(
  perfume: LayeringPerfume,
  format?: WardrobeFormatName,
  concentration?: string,
): LayeringScent {
  return {
    perfume,
    format: format ?? (isAttarProduct(perfume) ? 'ATTAR' : 'SPRAY'),
    concentration: concentration ?? concentrationLabel(perfume),
  };
}

export type LayeringVerdictLabel = 'Strong Synergy' | 'Balanced Blend' | 'Experimental' | 'Heavy Clash';

export interface BlendedAccord {
  name: string;
  score: number;
}

export interface LayeringResult {
  base: LayeringScent;
  top: LayeringScent;
  compatibilityScore: number;
  verdict: LayeringVerdictLabel;
  weatherFitScore: number;
  weatherDescription: string | null;
  suggestedApplication: string;
  combinedAccords: BlendedAccord[];
  expectedProfile: string[]; // exactly 3: Opening, Drydown, Watch-out / Spray Tip
  warnings: string[];
  communityBadge: string | null; // "Community-Proven Pair"
  communityInsight: string | null;
  weatherNote: string | null;
  personalBias: number;
}

const FRESH_KEYS = [
  'bergamot', 'lemon', 'citrus', 'mandarin', 'grapefruit', 'orange', 'lime',
  'pineapple', 'apple', 'pear', 'melon', 'peach', 'plum', 'currant',
  'aquatic', 'watery', 'green', 'fresh', 'aldehyd',
];
const DEEP_KEYS = [
  'oud', 'agarwood', 'smoky', 'smoke', 'birch', 'incense', 'woody',
  'sandalwood', 'cedar', 'vetiver', 'patchouli', 'amber', 'vanilla',
  'tonka', 'benzoin', 'leather', 'animalic', 'myrrh', 'labdanum', 'balsamic',
];
/** Sharp marine only — generic "aquatic/fresh" does not clash (Hawas Ice is safe). */
const MARINE_SHARP_KEYS = ['calone', 'marine', 'ozonic', 'sea notes', 'oceanic'];
const ANIMALIC_KEYS = ['animalic', 'barnyard', 'castoreum', 'civet', 'hyraceum'];
const SWEET_KEYS = [
  'vanilla', 'tonka', 'caramel', 'honey', 'candy', 'sweet', 'ambroxan', 'ambrox', 'sugar', 'gourmand',
];
const ANCHOR_KEYS = ['bergamot', 'white musk', 'musk', 'cedar', 'amber', 'vanilla', 'cardamom', 'cardamon', 'sandalwood'];
const MIN_TERM_SCORE = 8;

type TermMap = Map<string, number>;

const toTerm = (t: WeightedTerm | string): WeightedTerm => (typeof t === 'string' ? { name: t, score: 20 } : t);

function norm(name: string): string {
  return name.replace(/^[\s\u00A0\u200B\uFEFF]+|[\s\u00A0\u200B\uFEFF]+$/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function termMap(p: LayeringPerfume): TermMap {
  const out: TermMap = new Map();
  const all = [...p.accords, ...p.notesTop.map(toTerm), ...p.notesMiddle.map(toTerm), ...p.notesBase.map(toTerm)];
  for (const term of all) {
    const key = norm(term.name);
    if (key) out.set(key, Math.max(out.get(key) ?? 0, term.score));
  }
  return out;
}

const hasTerm = (terms: TermMap, key: string) =>
  [...terms].some(([term, score]) => score >= MIN_TERM_SCORE && term.includes(key));
const hasAny = (terms: TermMap, keys: string[]) => keys.some((k) => hasTerm(terms, k));

function strength(terms: TermMap, keys: string[]): number {
  let total = 0;
  terms.forEach((score, term) => {
    if (keys.some((k) => term.includes(k))) total += score;
  });
  return Math.min(total, 200);
}

const heavyOud = (terms: TermMap) =>
  [...terms].some(([term, score]) => score >= 65 && (term.includes('oud') || term.includes('agarwood')));

function leadTerm(terms: TermMap, keys: string[]): string | null {
  let best: [string, number] | null = null;
  terms.forEach((score, term) => {
    if (score >= MIN_TERM_SCORE && keys.some((k) => term.includes(k))) {
      if (!best || score > best[1]) best = [term, score];
    }
  });
  return best ? (best as [string, number])[0] : null;
}

const effLong = (p: LayeringPerfume) => (p.longevity > 0 ? p.longevity : 3.0);
const effSill = (p: LayeringPerfume) => (p.sillage > 0 ? p.sillage : 2.5);
const clamp100 = (v: number) => Math.max(0, Math.min(100, Math.round(v)));

export interface LayeringWeather {
  apparentTemperatureC: number;
  humidityPercent: number;
  windSpeedKmh?: number;
}

export function analyzeLayering(
  base: LayeringScent,
  top: LayeringScent,
  weather: LayeringWeather | null,
  community: CommunityCalibration | null = null,
  personalBias = 0,
  date: Date = new Date(),
): LayeringResult {
  const baseTerms = termMap(base.perfume);
  const topTerms = termMap(top.perfume);

  const baseFresh = strength(baseTerms, FRESH_KEYS);
  const topFresh = strength(topTerms, FRESH_KEYS);
  const baseDeep = strength(baseTerms, DEEP_KEYS);
  const topDeep = strength(topTerms, DEEP_KEYS);

  const baseLongEff = effLong(base.perfume);
  const topLongEff = effLong(top.perfume);
  const baseSillEff = effSill(base.perfume);
  const topSillEff = effSill(top.perfume);
  const combinedSill = baseSillEff + topSillEff;

  const dualNuclear =
    base.perfume.longevity >= 4.2 && base.perfume.sillage >= 4.2 &&
    top.perfume.longevity >= 4.2 && top.perfume.sillage >= 4.2;

  const warnings: string[] = [];
  let score = 62;

  const sharedAnchors = ANCHOR_KEYS.filter((k) => hasTerm(baseTerms, k) && hasTerm(topTerms, k)).length;
  score += Math.min(sharedAnchors * 4, 16);

  if (topFresh >= 35 && baseDeep >= 35) {
    score += 14;
  } else if (baseFresh >= 35 && topDeep >= 35) {
    score += 4;
    warnings.push('Heavy-on-top layering can smother the base — try swapping the order.');
  }
  if (baseDeep >= 60 && topDeep >= 60 && Math.min(topFresh, baseFresh) < 35) {
    score -= 10;
    warnings.push('Two heavy bases compete instead of blending.');
  }
  if (baseFresh >= 60 && topFresh >= 60 && Math.max(baseDeep, topDeep) < 35) {
    score -= 6;
    warnings.push('All freshness with no anchor — the drydown may feel thin.');
  }

  if (base.format === 'ATTAR' && top.format === 'SPRAY') score += 8;

  const moderate = (v: number, lo: number, hi: number) => v >= lo && v <= hi;
  if (
    moderate(baseLongEff, 2.5, 4.2) && moderate(topLongEff, 2.5, 4.2) &&
    moderate(baseSillEff, 2.0, 4.2) && moderate(topSillEff, 2.0, 4.2)
  ) {
    score += 6;
  } else if (
    (baseLongEff < 1.5 || topLongEff < 1.5) &&
    (baseLongEff >= 3.5 || topLongEff >= 3.5)
  ) {
    score += 3;
  }

  const baseMarine = hasAny(baseTerms, MARINE_SHARP_KEYS);
  const topMarine = hasAny(topTerms, MARINE_SHARP_KEYS);
  const baseAnimalic = hasAny(baseTerms, ANIMALIC_KEYS);
  const topAnimalic = hasAny(topTerms, ANIMALIC_KEYS);
  if ((baseMarine && topAnimalic) || (topMarine && baseAnimalic)) {
    score -= 38;
    warnings.push('Marine vs. animalic clash: sharp calone/marine over animalic oud can read metallic and harsh.');
  } else if ((baseMarine && heavyOud(topTerms)) || (topMarine && heavyOud(baseTerms))) {
    score -= 18;
    warnings.push('Sharp aquatic over heavy oud can turn metallic — spray the fresh topper on clothing only.');
  }

  if (dualNuclear) {
    score -= 22;
    warnings.push('High olfactory fatigue / cloying risk: both bottles are nuclear performers.');
  } else if (
    strength(baseTerms, SWEET_KEYS) >= 40 && strength(topTerms, SWEET_KEYS) >= 40 && combinedSill >= 7.5
  ) {
    score -= 8;
    warnings.push('High olfactory fatigue / cloying risk: double sweetness builds fast.');
  }
  if (combinedSill >= 8.2) {
    score -= 8;
    warnings.push('Projection overload: together they will announce themselves.');
  }

  const communityCombo = community?.comboFor(base.perfume, top.perfume) ?? null;
  const compatibility = clamp100(clamp100(score) + (communityCombo?.synergyBoost ?? 0) + personalBias);
  const verdict: LayeringVerdictLabel =
    compatibility >= 80 ? 'Strong Synergy'
    : compatibility >= 62 ? 'Balanced Blend'
    : compatibility >= 45 ? 'Experimental'
    : 'Heavy Clash';

  // Today's Air Fit is weather physics, NOT pair chemistry: sillage-weighted
  // blend of each bottle's own suitability score in today's air. A proven
  // summer pair therefore tanks in winter air even at 90%+ compatibility.
  const realFeel = weather?.apparentTemperatureC ?? 24.0;
  const humidity = weather?.humidityPercent ?? 65;
  const hot = realFeel >= 30 || humidity >= 80;
  let weatherFit: number;
  let weatherNote: string | null = null;
  if (weather) {
    const wl = {
      apparentTemperatureC: realFeel,
      humidityPercent: humidity,
      windSpeedKmh: weather.windSpeedKmh ?? 10,
    };
    const likeOf = (p: LayeringPerfume) => ({
      name: p.name,
      brand: p.brand,
      winter: p.winter ?? 0,
      spring: p.spring ?? 0,
      summer: p.summer ?? 0,
      autumn: p.autumn ?? 0,
      people: p.people ?? 0,
      accords: p.accords,
    });
    const wb = effSill(base.perfume);
    const wt = effSill(top.perfume);
    const baseTotal = suitabilityScore(likeOf(base.perfume), wl, date).total;
    const topTotal = suitabilityScore(likeOf(top.perfume), wl, date).total;
    weatherFit = clamp100((baseTotal * wb + topTotal * wt) / (wb + wt));
    if (weatherFit < 65 && realFeel <= 16 && baseFresh + topFresh >= 35) {
      weatherNote = `Cool ${Math.round(realFeel)}°C air mutes fresh citrus/fruity projection — best in warm weather`;
    }
  } else {
    let fit = 96.0;
    if (realFeel > 27) fit -= Math.min((realFeel - 27) * 2.0, 36.0);
    if (humidity > 70) fit -= Math.min((humidity - 70) * 0.3, 9.0);
    if (combinedSill > 6) fit -= Math.min((combinedSill - 6) * 5.0, 20.0);
    if (realFeel >= 30 && combinedSill >= 7) fit -= 8.0;
    if (realFeel >= 32 && dualNuclear) fit -= 6.0;
    weatherFit = Math.max(20, Math.min(96, Math.round(fit)));
  }
  if (hot && combinedSill >= 7) {
    warnings.push('High heat and humidity push projection hard — cut trigger counts.');
  }

  const suggested = suggestedApplication(base, top, baseSillEff, combinedSill, hot);
  const profile = expectedProfile(
    base, top, baseTerms, topTerms, baseFresh, topFresh, baseDeep,
    Math.max(baseLongEff, topLongEff), combinedSill, hot, warnings,
  );

  return {
    base,
    top,
    compatibilityScore: compatibility,
    verdict,
    weatherFitScore: weatherFit,
    weatherDescription: weather
      ? `${Math.round(realFeel)}° RealFeel · ${Math.round(humidity)}% humidity`
      : null,
    suggestedApplication: suggested,
    combinedAccords: blendedAccords(base.perfume, top.perfume),
    expectedProfile: profile,
    warnings: [...new Set(warnings)],
    communityBadge: communityCombo ? 'Community-Proven Pair' : null,
    communityInsight: communityCombo?.insight?.trim() ? communityCombo.insight : null,
    weatherNote,
    personalBias,
  };
}

function suggestedApplication(
  base: LayeringScent,
  top: LayeringScent,
  baseSillEff: number,
  combinedSill: number,
  hot: boolean,
): string {
  const baseSprays = hot || baseSillEff >= 4.0 ? 1 : 2;
  const topSprayLabel = hot || combinedSill >= 7.5 ? '1 spray' : '1–2 sprays';
  const sprayWord = (n: number) => (n === 1 ? '1 spray' : `${n} sprays`);
  const b = scentDisplayName(base);
  const t = scentDisplayName(top);
  // Generated from the SELECTED bottles only. A matched combo's curated
  // `order` text names its own bottles (e.g. "2 sprays L'Aventure…") and
  // must never be rendered verbatim for an unrelated selection.
  if (base.format === 'ATTAR' && top.format === 'SPRAY') {
    return `1 dab ${b} on pulse points first, let settle 2 min, then ${topSprayLabel} ${t} on shirt`;
  }
  if (base.format === 'SPRAY' && top.format === 'ATTAR') {
    return `${sprayWord(baseSprays)} ${b} on chest first, let settle 2 min, then 1 dab ${t} on pulse points`;
  }
  if (base.format === 'ATTAR' && top.format === 'ATTAR') {
    return `1 dab ${b} on pulse points first, let settle 2 min, then 1 dab ${t} on a different pulse point`;
  }
  return `${sprayWord(baseSprays)} ${b} on chest/neck first, let settle 2 min, then ${topSprayLabel} ${t} on collar/wrists`;
}

function expectedProfile(
  base: LayeringScent,
  top: LayeringScent,
  baseTerms: TermMap,
  topTerms: TermMap,
  baseFresh: number,
  topFresh: number,
  baseDeep: number,
  maxLongevity: number,
  combinedSill: number,
  hot: boolean,
  warnings: string[],
): string[] {
  void baseFresh;
  void baseDeep;
  // Leads come from real accord weights first; note names (nominal weight
  // in the slim DB) only fill gaps, so e.g. Hawas Ice's drydown leads with
  // its first base note (Musk), never a stray deep-keyed note like Amber.
  const accordTermsOf = (p: LayeringPerfume): TermMap => termMap({ ...p, notesTop: [], notesMiddle: [], notesBase: [] });
  const noteName = (t: WeightedTerm | string): string => (typeof t === 'string' ? t : t.name);
  const topLead =
    leadTerm(accordTermsOf(top.perfume), FRESH_KEYS) ??
    (top.perfume.notesTop[0] !== undefined ? noteName(top.perfume.notesTop[0]) : undefined) ??
    top.perfume.accords[0]?.name ??
    'the top notes';
  const baseLead =
    leadTerm(accordTermsOf(base.perfume), DEEP_KEYS) ??
    (base.perfume.notesBase[0] !== undefined ? noteName(base.perfume.notesBase[0]) : undefined) ??
    base.perfume.accords[0]?.name ??
    'the base notes';

  const opening =
    topFresh >= 35
      ? `Opening: ${topLead} lifts the first minutes over ${baseLead} — bright up top, richer underneath.`
      : `Opening: ${topLead} leads; dense and assertive from the first spray.`;

  const longPhrase =
    maxLongevity >= 4.2 ? 'all-day longevity'
    : maxLongevity >= 3.5 ? '8+ hours'
    : maxLongevity >= 2.5 ? 'a full workday'
    : 'a few hours';
  const sillPhrase = combinedSill >= 6.0 ? 'head-turning' : combinedSill >= 4.0 ? 'noticeable' : 'close-to-skin';
  const drydown =
    `Drydown: ${base.perfume.name}'s ${baseLead} carries the tail as ${topLead} fades — ` +
    `${longPhrase} with a ${sillPhrase} trail.`;

  const watchBody =
    warnings.length > 0
      ? `${warnings[0]} Keep trigger counts low.`
      : base.format === 'ATTAR' && top.format === 'SPRAY'
        ? "Dab the oil on pulse points first and spray the topper on clothing so the oil isn't smothered."
        : hot
          ? 'Heat pushes projection — spray clothing, keep triggers low, and skip pulse points.'
          : 'Refresh with the topper only; reapplying the base overloads the drydown.';
  return [opening, drydown, `Watch-out / Spray Tip: ${watchBody}`];
}

function combineAccords(
  base: WeightedTerm[],
  top: WeightedTerm[],
): Map<string, number> {
  const out = new Map<string, number>();
  for (const term of [...base, ...top]) {
    const key = norm(term.name);
    if (key) out.set(key, (out.get(key) ?? 0) + term.score);
  }
  return out;
}

function blendedAccords(base: LayeringPerfume, top: LayeringPerfume): BlendedAccord[] {
  let combined = combineAccords(base.accords, top.accords);
  if (combined.size === 0) {
    const toTerms = (lists: Array<Array<WeightedTerm | string>>) => lists.flat().map(toTerm);
    combined = combineAccords(
      toTerms([base.notesTop, base.notesMiddle, base.notesBase]),
      toTerms([top.notesTop, top.notesMiddle, top.notesBase]),
    );
  }
  if (combined.size === 0) return [];
  const maxSum = Math.max(...combined.values());
  if (maxSum <= 0) return [];
  return [...combined.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([name, sum]) => ({ name, score: Math.max(0, Math.min(100, Math.round((sum * 100) / maxSum))) }));
}
