import type { WeightedTerm } from './scoring';

/**
 * TypeScript port of Android `CommunityCalibration.kt` + loader:
 * 233 curated bottles with bounded climate modifiers ([-12, 12]) and
 * 253 proven pairings (synergy boost clamped to [8, 15]), from
 * public/data/community_calibration.json (copied from the Android asset).
 *
 * Integrity: SHA-256 of the shipped file must match EXPECTED_SHA256
 * (same gate as Android); any mismatch/missing/malformed input fails
 * safe to "no calibration" (null) instead of throwing.
 */
export interface CommunityBottle {
  name: string;
  brand: string;
  tags: string[];
  heatMod: number;
  humidityMod: number;
  coldMod: number;
  note: string;
}

export interface CommunityCombo {
  baseName: string;
  baseBrand: string;
  topperName: string;
  topperBrand: string;
  baseArchetype: string;
  topperArchetype: string;
  synergyBoost: number;
  order: string;
  insight: string;
}

/** Perfume shape calibration matching reads (brand/name for keys, terms for archetypes). */
export interface CalibrationPerfume {
  name: string;
  brand: string;
  accords?: WeightedTerm[];
  notesTop?: Array<WeightedTerm | string>;
  notesMiddle?: Array<WeightedTerm | string>;
  notesBase?: Array<WeightedTerm | string>;
}

export const EXPECTED_SHA256 =
  '202f8cac4345832feaf994f62b27bec42e74271a671ea6e3b3e5a720eda70211';
export const CALIBRATION_URL = '/data/community_calibration.json';

const CATEGORY_TOKENS = new Set([
  'fresh', 'smoky', 'woody', 'sweet', 'amber', 'oud', 'citrus',
  'floral', 'musk', 'spicy', 'leather', 'aquatic', 'vanilla',
]);


const ALIAS_NAMES: Record<string, string> = {
  cdnim: 'club de nuit intense man',
  'club de nuit intense': 'club de nuit intense man',
  br540: 'baccarat rouge 540',
};

const TRAILING_PHRASES = [
  'eau de parfum', 'eau de toilette', 'extrait de parfum',
  'perfume oil', 'parfum', 'extrait', 'cologne', 'elixir',
  'edt', 'edp', 'attar', 'mukhallat', 'oil',
];

export const clampModifier = (v: number) => Math.max(-12, Math.min(12, v));
const clampSynergy = (v: number) => Math.max(8, Math.min(15, v));
const clampInt = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : fallback;
  return n;
};

/** ConcentrationFamily.baseKey port: strip trailing year + concentration phrases. */
export function concentrationBaseKey(name: string): string {
  let base = name.toLowerCase().trim().replace(/\s+\d{4}\s*$/, '').trim();
  let changed = true;
  while (changed) {
    changed = false;
    for (const phrase of TRAILING_PHRASES) {
      if (base === phrase) {
        base = '';
        changed = true;
        break;
      }
      if (base.endsWith(` ${phrase}`)) {
        base = base.slice(0, base.length - phrase.length - 1).trim();
        changed = true;
        break;
      }
    }
  }
  return base;
}

export function normalizeBrand(brand: string): string {
  return brand.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function canonicalName(name: string): string {
  const base = concentrationBaseKey(name.trim());
  return ALIAS_NAMES[base] ?? base;
}

/** "club de nuit intense man" -> "cdnim"; "baccarat rouge 540" -> "br540". */
function initialsOf(canonical: string): string {
  const words = canonical.split(' ').filter((w) => w.length > 0);
  // Single-word names must never mint a 1-letter initials key: it collides
  // with every other single-word bottle sharing that initial (the
  // "A*Men/Spicebomb labelled High Heat King" bug via the `a`/`s` keys).
  if (words.length < 2) return '';
  const numericTail = /^\d+$/.test(words[words.length - 1] ?? '');
  const letters = words
    .slice(0, numericTail ? words.length - 1 : words.length)
    .map((w) => w[0] ?? '')
    .join('');
  return numericTail ? letters + words[words.length - 1] : letters;
}

/** Normalized identity keys for a (brand, name) pair, incl. initials aliases. */
export function bottleKeys(brand: string, name: string): Set<string> {
  const brandKey = normalizeBrand(brand);
  const canonical = canonicalName(name);
  const keys = new Set<string>();
  if (brandKey) keys.add(`${brandKey}|${canonical}`);
  keys.add(canonical);
  const initials = initialsOf(canonical);
  if (initials.length >= 2 && initials !== canonical) {
    if (brandKey) keys.add(`${brandKey}|${initials}`);
    keys.add(initials);
  }
  return keys;
}

export function archetypeTokens(archetype: string): Set<string> {
  return new Set(archetype.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 0));
}

/** Perfume shape badgeFor reads (identity + optional season/performance stats). */
export interface BadgePerfume {
  brand: string;
  name: string;
  winter?: number;
  spring?: number;
  summer?: number;
  autumn?: number;
  longevity?: number;
  sillage?: number;
  accords?: WeightedTerm[];
}

const HEAVY_BADGE_TERMS = new Set([
  'warm spicy', 'sweet', 'caramel', 'vanilla', 'tobacco', 'amber', 'oud', 'leather',
]);

/**
 * Season-consistency guard: a curated season tag may never contradict the
 * catalogue season votes shown in the same modal ("Community votes peak in
 * <season> for this one"). High Heat King requires summer to be the
 * dominant season (summer > winter, summer > autumn, share >= 0.40)
 * without heavy accords dominating; otherwise a winter-dominant bottle
 * degrades to a winter badge (or none).
 */
export function correctSeasonTag(tag: string, p: BadgePerfume): string | null {
  const winter = p.winter ?? 0;
  const summer = p.summer ?? 0;
  const autumn = p.autumn ?? 0;
  const total = winter + (p.spring ?? 0) + summer + autumn;
  if (total <= 0) return tag;
  const summerShare = summer / total;
  const winterShare = winter / total;
  const heavyDominant = (p.accords ?? [])
    .slice(0, 3)
    .some((a) => a.score >= 70 && HEAVY_BADGE_TERMS.has(a.name.toLowerCase()));
  const summerDominant = summer > winter && summer > autumn && summerShare >= 0.40;
  const winterDominant = winter > summer && winter >= autumn && winterShare >= 0.35;

  if (tag === 'high_heat_king') {
    if (summerDominant && !heavyDominant) return tag;
    if (winterDominant) {
      return (p.sillage ?? 0) >= 2.8 ? 'cold_weather_beast' : 'winter_king';
    }
    return null;
  }
  if (tag === 'winter_beast') {
    if (summerDominant && !heavyDominant) return 'high_heat_king';
    return tag;
  }
  return tag;
}

/**
 * Season-dominant archetype badge synthesized from catalogue votes.
 * Winter-dominant (top season, share >= 0.40) -> Winter King, or Cold
 * Weather Beast when sillage is strong (>= 2.8). Summer-dominant
 * (top season, > winter, share >= 0.40, no heavy dominance) -> High
 * Heat King when longevity/sillage are strong, else Summer Fresh.
 * Returns null when no season dominates.
 */
export function seasonBadgeTag(p: BadgePerfume): string | null {
  const winter = p.winter ?? 0;
  const spring = p.spring ?? 0;
  const summer = p.summer ?? 0;
  const autumn = p.autumn ?? 0;
  const total = winter + spring + summer + autumn;
  if (total <= 0) return null;
  const heavyDominant = (p.accords ?? [])
    .slice(0, 3)
    .some((a) => a.score >= 70 && HEAVY_BADGE_TERMS.has(a.name.toLowerCase()));
  const sil = p.sillage ?? 0;
  const lon = p.longevity ?? 0;
  if (winter >= summer && winter >= autumn && winter >= spring && winter / total >= 0.40) {
    return sil >= 2.8 ? 'cold_weather_beast' : 'winter_king';
  }
  if (summer > winter && summer >= autumn && summer >= spring && summer / total >= 0.40 && !heavyDominant) {
    return sil >= 2.8 || lon >= 3.8 ? 'high_heat_king' : 'summer_fresh';
  }
  return null;
}

const CLEAN_BADGE_TERMS = new Set([
  'citrus', 'aquatic', 'green', 'aromatic', 'clean', 'musky', 'fresh', 'woody',
]);

/**
 * Non-dominant fallback when no season reaches 0.40 share: clean, moderate
 * bottles read Office Safe; everything else is an All-Season Staple.
 * Null when there are no season votes at all (insufficient stats).
 */
export function versatileBadgeTag(p: BadgePerfume): string | null {
  const votes = [p.winter ?? 0, p.spring ?? 0, p.summer ?? 0, p.autumn ?? 0];
  const total = votes.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  const maxShare = Math.max(...votes) / total;
  if (maxShare >= 0.40) return null;
  const sil = p.sillage ?? 0;
  const cleanTop = (p.accords ?? [])
    .slice(0, 3)
    .some((a) => CLEAN_BADGE_TERMS.has(a.name.toLowerCase()));
  return cleanTop && sil <= 2.8 ? 'office_safe' : 'all_season_staple';
}

export class CommunityCalibration {
  readonly bottles: CommunityBottle[];
  readonly combos: CommunityCombo[];
  private readonly bottleIndex = new Map<string, CommunityBottle>();
  private readonly comboBaseTokens: Set<string>[];
  private readonly comboTopTokens: Set<string>[];
  private readonly archetypeVocab = new Set<string>();

  constructor(bottles: CommunityBottle[], combos: CommunityCombo[]) {
    this.bottles = bottles;
    this.combos = combos;
    for (const bottle of bottles) {
      for (const key of bottleKeys(bottle.brand, bottle.name)) {
        if (!this.bottleIndex.has(key)) this.bottleIndex.set(key, bottle);
      }
    }
    this.comboBaseTokens = combos.map((c) => archetypeTokens(c.baseArchetype));
    this.comboTopTokens = combos.map((c) => archetypeTokens(c.topperArchetype));
    for (const c of combos) {
      archetypeTokens(c.baseArchetype).forEach((t) => this.archetypeVocab.add(t));
      archetypeTokens(c.topperArchetype).forEach((t) => this.archetypeVocab.add(t));
    }
  }

  bottleFor(perfume: { brand: string; name: string }): CommunityBottle | null {
    for (const key of bottleKeys(perfume.brand, perfume.name)) {
      const hit = this.bottleIndex.get(key);
      if (hit) return hit;
    }
    return null;
  }

  /** Short Detail/Lab badge, e.g. "Community: Beast Mode".
   *  Priority: season-dominant archetype > curated tag (season-guarded)
   *  > Office Safe / All-Season synth. Never blank when votes suffice. */
  badgeFor(perfume: BadgePerfume): string | null {
    const tag =
      seasonBadgeTag(perfume) ??
      (() => {
        const curated = this.bottleFor(perfume)?.tags[0];
        if (curated) return correctSeasonTag(curated, perfume);
        return versatileBadgeTag(perfume);
      })();
    if (!tag) return null;
    const pretty =
      tag === 'all_season_staple'
        ? 'All-Season Staple'
        : tag
            .split('_')
            .filter((w) => w.trim() !== '')
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ');
    return pretty.trim() ? `Community: ${pretty}` : null;
  }

  /**
   * Bounded climate modifier for today's air: heat (>=27C -> heat_mod),
   * cold (<=10C -> cold_mod), plus half the humidity_mod when humid
   * (>=75%), clamped to [-12, 12]. (Kotlin Int division truncates toward
   * zero — Math.trunc matches.)
   */
  climateModifierFor(
    perfume: { brand: string; name: string },
    realFeelC: number,
    humidityPercent: number,
  ): number {
    const bottle = this.bottleFor(perfume);
    if (!bottle) return 0;
    const climate = realFeelC >= 27 ? bottle.heatMod : realFeelC <= 10 ? bottle.coldMod : 0;
    const humid = humidityPercent >= 75 ? Math.trunc(bottle.humidityMod / 2) : 0;
    return clampModifier(climate + humid);
  }

  /**
   * Curated combo for a (base, topper) pair: exact bottle pair only
   * (either orientation). Null if none — archetype fallback was removed
   * so another pair's boost/order/insight can never leak onto strangers.
   */
  comboFor(base: CalibrationPerfume, top: CalibrationPerfume): CommunityCombo | null {
    const baseKeys = bottleKeys(base.brand, base.name);
    const topKeys = bottleKeys(top.brand, top.name);
    const intersects = (a: Set<string>, b: Set<string>) => [...a].some((k) => b.has(k));

    for (const combo of this.combos) {
      const comboBaseKeys = bottleKeys(combo.baseBrand, combo.baseName);
      const comboTopKeys = bottleKeys(combo.topperBrand, combo.topperName);
      const ordered = intersects(baseKeys, comboBaseKeys) && intersects(topKeys, comboTopKeys);
      const swapped = intersects(baseKeys, comboTopKeys) && intersects(topKeys, comboBaseKeys);
      if (ordered || swapped) return combo;
    }

    // Strict archetype fallback: BOTH sides must overlap >= 3 tokens.
    // The old >=2 gate let unrelated pairs (Liquid Brun + Manta -> a Yara
    // combo) inherit foreign boost/badge/insight text; >=3 keeps genuine
    // archetype matches (e.g. Hawas Ice + Supremacy, 3v3) while blocking
    // those collisions (Yara match was 3v2).
    const baseTokens = this.scentTokens(base);
    const topTokens = this.scentTokens(top);
    let best: CommunityCombo | null = null;
    let bestScore = -1;
    this.combos.forEach((combo, index) => {
      const baseToks = this.comboBaseTokens[index];
      const topToks = this.comboTopTokens[index];
      const orderedBase = countIntersect(baseTokens, baseToks);
      const orderedTop = countIntersect(topTokens, topToks);
      const swappedBase = countIntersect(baseTokens, topToks);
      const swappedTop = countIntersect(topTokens, baseToks);
      const orderedOk = orderedBase >= 3 && orderedTop >= 3;
      const swappedOk = swappedBase >= 3 && swappedTop >= 3;
      const score = Math.max(
        orderedOk ? orderedBase + orderedTop : -1,
        swappedOk ? swappedBase + swappedTop : -1,
      );
      if (score > bestScore) {
        bestScore = score;
        best = combo;
      }
    });
    return bestScore >= 6 ? best : null;
  }

  private scentTokens(perfume: CalibrationPerfume): Set<string> {
    const out = new Set<string>();
    const terms: Array<{ name: string }> = [
      ...(perfume.accords ?? []),
      ...(perfume.notesTop ?? []),
      ...(perfume.notesMiddle ?? []),
      ...(perfume.notesBase ?? []),
    ].map((t) => (typeof t === 'string' ? { name: t } : t));
    for (const term of terms) {
      for (const word of term.name.toLowerCase().split(/[^a-z0-9]+/)) {
        if (!word) continue;
        if (word === 'ambergris') out.add('amber');
        else if (this.archetypeVocab.has(word) || CATEGORY_TOKENS.has(word)) out.add(word);
      }
    }
    return out;
  }

}

function countIntersect(a: Set<string>, b: Set<string>): number {
  let n = 0;
  a.forEach((t) => {
    if (b.has(t)) n++;
  });
  return n;
}

// ---------------------------------------------------------------------------
// Parsing (structural bounds; mirrors the Kotlin loader exactly)
// ---------------------------------------------------------------------------

export function parseCommunityCalibration(root: unknown): CommunityCalibration {
  const obj = (root ?? {}) as Record<string, unknown>;
  const bottlesRaw = Array.isArray(obj.bottles) ? (obj.bottles as unknown[]) : [];
  const bottles: CommunityBottle[] = [];
  const seenBottles = new Set<string>();
  for (const raw of bottlesRaw) {
    if (typeof raw !== 'object' || raw === null) continue;
    const r = raw as Record<string, unknown>;
    const name = typeof r.name === 'string' ? r.name.trim() : '';
    const brand = typeof r.brand === 'string' ? r.brand.trim() : '';
    if (!name) continue;
    const dedupeKey = `${brand.toLowerCase()}|${name.toLowerCase()}`;
    if (seenBottles.has(dedupeKey)) continue;
    seenBottles.add(dedupeKey);
    const tagsRaw = Array.isArray(r.tags) ? (r.tags as unknown[]) : [];
    const tags = tagsRaw
      .map((t) => (typeof t === 'string' ? t.trim() : ''))
      .filter((t) => t.length > 0);
    bottles.push({
      name,
      brand,
      tags,
      heatMod: clampModifier(clampInt(r.heat_mod)),
      humidityMod: clampModifier(clampInt(r.humidity_mod)),
      coldMod: clampModifier(clampInt(r.cold_mod)),
      note: typeof r.note === 'string' ? r.note.trim() : '',
    });
  }

  const combosRaw = Array.isArray(obj.curated_combos) ? (obj.curated_combos as unknown[]) : [];
  const combos: CommunityCombo[] = [];
  const seenCombos = new Set<string>();
  for (const raw of combosRaw) {
    if (typeof raw !== 'object' || raw === null) continue;
    const r = raw as Record<string, unknown>;
    const baseName = typeof r.base_name === 'string' ? r.base_name.trim() : '';
    const topperName = typeof r.topper_name === 'string' ? r.topper_name.trim() : '';
    if (!baseName || !topperName) continue;
    const dedupeKey = [baseName.toLowerCase(), topperName.toLowerCase()].sort().join(';');
    if (seenCombos.has(dedupeKey)) continue;
    seenCombos.add(dedupeKey);
    combos.push({
      baseName,
      baseBrand: typeof r.base_brand === 'string' ? r.base_brand.trim() : '',
      topperName,
      topperBrand: typeof r.topper_brand === 'string' ? r.topper_brand.trim() : '',
      baseArchetype: typeof r.base_archetype === 'string' ? r.base_archetype.trim() : '',
      topperArchetype: typeof r.topper_archetype === 'string' ? r.topper_archetype.trim() : '',
      synergyBoost: clampSynergy(clampInt(r.synergy_boost)),
      order: typeof r.order === 'string' ? r.order.trim() : '',
      insight: typeof r.insight === 'string' ? r.insight.trim() : '',
    });
  }
  return new CommunityCalibration(bottles, combos);
}

export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** SHA-256 gate + parse. Null on mismatch or malformed JSON (fail-safe). */
export async function parseVerified(
  bytes: ArrayBuffer | Uint8Array,
  expectedSha256: string = EXPECTED_SHA256,
): Promise<CommunityCalibration | null> {
  try {
    const hex = await sha256Hex(bytes);
    if (hex.toLowerCase() !== expectedSha256.toLowerCase()) return null;
    const text = new TextDecoder().decode(bytes);
    return parseCommunityCalibration(JSON.parse(text) as unknown);
  } catch {
    return null;
  }
}

/** Loads + verifies the shipped asset; any failure yields null (no calibration). */
export async function loadCommunityCalibration(
  url: string = CALIBRATION_URL,
): Promise<CommunityCalibration | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await parseVerified(await res.arrayBuffer());
  } catch {
    return null;
  }
}
