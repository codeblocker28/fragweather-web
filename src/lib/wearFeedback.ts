import { db } from './dexieDb';
import { concentrationBaseKey, normalizeBrand } from './communityCalibration';
import type { WeightedTerm } from './scoring';

/**
 * Port of Android `WearFeedback.kt`: stable bottle/family/pair keys and the
 * bounded personal skin/climate bias in [-15, +15], computed purely from
 * local Dexie history (zero network). Exact bottle/pair matches weigh most;
 * the recorded accord family adds a lighter signal; feedback recorded far
 * from today's temperature/humidity band is dampened. Deterministic.
 */
export interface WearFeedbackRecord {
  id?: number;
  primaryKey: string;
  secondaryKey: string;
  realFeelC: number;
  humidity: number;
  isDay: boolean;
  rating: 1 | -1;
  createdAt: number;
}

export interface FeedbackPerfume {
  name: string;
  brand: string;
  accords: WeightedTerm[];
}

export const MIN_BIAS = -15;
export const MAX_BIAS = 15;

export function bottleKey(brand: string, name: string): string {
  return `${normalizeBrand(brand)}|${concentrationBaseKey(name.trim())}`;
}

export function bottleKeyOf(p: FeedbackPerfume): string {
  return bottleKey(p.brand, p.name);
}

export function familyKey(family: string | null | undefined): string {
  return !family || family.trim() === '' ? '' : `family:${family.toLowerCase().trim()}`;
}

/** Dominant (first) accord family of a perfume, lowercase; null if none. */
export function familyOf(p: FeedbackPerfume): string | null {
  const first = p.accords[0]?.name?.toLowerCase().trim();
  return first ? first : null;
}

/** 1.0 in-band (±5°C / ±20% RH), 0.5 near-band (±10°C / ±35%), else 0.25. */
export function bandFactor(row: { realFeelC: number; humidity: number }, realFeelC: number, humidityPercent: number): number {
  const dTemp = Math.abs(row.realFeelC - realFeelC);
  const dHum = Math.abs(row.humidity - humidityPercent);
  if (dTemp <= 5.0 && dHum <= 20) return 1.0;
  if (dTemp <= 10.0 && dHum <= 35) return 0.5;
  return 0.25;
}

export function bottleBias(
  feedback: WearFeedbackRecord[],
  perfume: FeedbackPerfume,
  realFeelC: number,
  humidityPercent: number,
): number {
  const key = bottleKeyOf(perfume);
  const family = familyKey(familyOf(perfume));
  let total = 0;
  for (const row of feedback) {
    let weight: number;
    if (row.primaryKey === key) weight = 2.0;
    else if (family !== '' && row.secondaryKey === family) weight = 1.0;
    else continue;
    total += row.rating * weight * bandFactor(row, realFeelC, humidityPercent);
  }
  return Math.max(MIN_BIAS, Math.min(MAX_BIAS, Math.round(total)));
}

export function pairBias(
  feedback: WearFeedbackRecord[],
  base: FeedbackPerfume,
  top: FeedbackPerfume,
  realFeelC: number,
  humidityPercent: number,
): number {
  const baseKey = bottleKeyOf(base);
  const topKey = bottleKeyOf(top);
  let total = 0;
  for (const row of feedback) {
    let weight: number;
    if (row.primaryKey === baseKey && row.secondaryKey === topKey) weight = 3.0;
    else if (row.primaryKey === baseKey || row.primaryKey === topKey) weight = 1.0;
    else continue;
    total += row.rating * weight * bandFactor(row, realFeelC, humidityPercent);
  }
  return Math.max(MIN_BIAS, Math.min(MAX_BIAS, Math.round(total)));
}

// ---------------------------------------------------------------------------
// Dexie storage helpers (wearFeedback table, Dexie v3)
// ---------------------------------------------------------------------------

export interface FeedbackWeather {
  apparentTemperatureC: number;
  humidityPercent: number;
  isDay?: boolean;
}

export async function getAllWearFeedback(): Promise<WearFeedbackRecord[]> {
  const rows = await db.wearFeedback.orderBy('createdAt').toArray();
  return rows.map((r) => ({ ...r, rating: (r.rating < 0 ? -1 : 1) as 1 | -1 }));
}

export async function addWearFeedback(record: Omit<WearFeedbackRecord, 'id' | 'createdAt'>): Promise<number> {
  return db.wearFeedback.add({ ...record, createdAt: Date.now() }) as Promise<number>;
}

/** Bottle feedback: primaryKey = bottle key, secondaryKey = family:<dominant accord>. */
export async function recordBottleFeedback(
  perfume: FeedbackPerfume,
  rating: 1 | -1,
  weather: FeedbackWeather | null,
): Promise<void> {
  await addWearFeedback({
    primaryKey: bottleKeyOf(perfume),
    secondaryKey: familyKey(familyOf(perfume)),
    realFeelC: weather?.apparentTemperatureC ?? 24,
    humidity: weather?.humidityPercent ?? 65,
    isDay: weather?.isDay ?? true,
    rating,
  });
}

/** Pair feedback: primaryKey = base bottle key, secondaryKey = topper bottle key. */
export async function recordPairFeedback(
  base: FeedbackPerfume,
  top: FeedbackPerfume,
  rating: 1 | -1,
  weather: FeedbackWeather | null,
): Promise<void> {
  await addWearFeedback({
    primaryKey: bottleKeyOf(base),
    secondaryKey: bottleKeyOf(top),
    realFeelC: weather?.apparentTemperatureC ?? 24,
    humidity: weather?.humidityPercent ?? 65,
    isDay: weather?.isDay ?? true,
    rating,
  });
}

export async function resetWearFeedback(): Promise<void> {
  await db.wearFeedback.clear();
}
