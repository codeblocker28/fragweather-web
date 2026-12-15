/**
 * TypeScript port of Android `Concentrations.kt` (v1.1.0) — database-driven
 * concentration families. perfumes.db has no concentration column: each
 * concentration is its own catalogue row whose name carries the marker.
 * A fragrance's real concentrations are exactly the sibling rows sharing
 * brand + base name — never invented. Unmarked spray rows default to EDP.
 */

export interface FamilyRow {
  id: number;
  name: string;
  brand: string;
  collection: string;
  attarCtx?: boolean;
}

export interface FamilyVariant extends FamilyRow {
  isAttar: boolean;
  label: string;
}

const TRAILING_PHRASES = [
  'eau de parfum',
  'eau de toilette',
  'extrait de parfum',
  'perfume oil',
  'parfum',
  'extrait',
  'cologne',
  'elixir',
  'edt',
  'edp',
  'attar',
  'mukhallat',
  'oil',
];

export const LABEL_ORDER: Record<string, number> = {
  EDT: 0,
  EDP: 1,
  Parfum: 2,
  Extrait: 3,
  Elixir: 4,
  Cologne: 5,
  'Pure Oil': 6,
  Attar: 7,
  'Musk Oil': 8,
};

/** Concentration choices offered for free-form scents (custom + Lab slots). */
export const SPRAY_CONCENTRATIONS = ['EDT', 'EDP', 'Parfum', 'Extrait', 'Elixir', 'Cologne'];
export const ATTAR_CONCENTRATIONS = ['Pure Oil', 'Attar', 'Musk Oil'];

/** Normalized identity of a fragrance ignoring its concentration suffix. */
export function baseKey(name: string): string {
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

const ATTAR_TOKENS = new Set(['attar', 'oil', 'mukhallat', 'dehn', 'dehnal']);

/**
 * True only for genuine attar/oil catalogue products (name/brand/collection
 * tokens include attar, oil, mukhallat, or dehn). Matches Android exactly.
 */
export function isAttarProduct(p: { name: string; brand: string; collection: string; attarCtx?: boolean }): boolean {
  if (p.attarCtx) return true;
  const tokens = new Set(`${p.name} ${p.brand} ${p.collection}`.toLowerCase().split(/[^a-z0-9]+/));
  return [...ATTAR_TOKENS].some((t) => tokens.has(t));
}

function nameTokens(name: string): Set<string> {
  return new Set(name.toLowerCase().split(/[^a-z0-9]+/));
}

/**
 * Concentration explicitly stated by the row's own name, or null when
 * unlabeled. Attar/oil rows are always explicit (Pure Oil by default).
 */
export function explicitLabel(p: { name: string; brand: string; collection: string }): string | null {
  const n = p.name.toLowerCase();
  if (isAttarProduct(p)) {
    const tokens = nameTokens(p.name);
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
  return null;
}

/** Context-free label: explicit marker, else the EDP default. */
export function concentrationLabel(p: { name: string; brand: string; collection: string }): string {
  return explicitLabel(p) ?? 'EDP';
}

/**
 * Family-aware labels by row id. Classic unlabeled base bottles carry no
 * marker; when siblings explicitly say EDP/Parfum the unlabeled base is
 * the EDT. With no explicit sibling it keeps the EDP default.
 */
export function familyLabels(rows: FamilyRow[]): Map<number, string> {
  const sprays = rows.filter((r) => !isAttarProduct(r));
  const hasExplicitEdpOrParfum = sprays.some((r) => {
    const l = explicitLabel(r);
    return l === 'EDP' || l === 'Parfum';
  });
  const out = new Map<number, string>();
  for (const row of rows) {
    const explicit = explicitLabel(row);
    const resolved = explicit ?? (!isAttarProduct(row) && hasExplicitEdpOrParfum ? 'EDT' : 'EDP');
    out.set(row.id, resolved);
  }
  return out;
}

/**
 * All sibling variants of [target] (same brand + baseKey), sorted by label
 * preference then id, always including the target itself.
 */
export function buildFamilyVariants(rows: FamilyRow[], targetId: number): FamilyVariant[] {
  const target = rows.find((r) => r.id === targetId);
  if (!target) return [];
  const base = baseKey(target.name);
  const matched = rows.filter(
    (r) => r.brand.toLowerCase() === target.brand.toLowerCase() && baseKey(r.name) === base,
  );
  const withSelf = matched.some((r) => r.id === target.id) ? matched : [...matched, target];
  const labels = familyLabels(withSelf);
  return withSelf
    .map((r) => ({ ...r, isAttar: isAttarProduct(r), label: labels.get(r.id) ?? 'EDP' }))
    .sort((a, b) => (LABEL_ORDER[a.label] ?? 99) - (LABEL_ORDER[b.label] ?? 99) || a.id - b.id);
}
