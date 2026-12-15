import type { WeightedTerm } from './scoring';

/**
 * Deterministic real life wear evolution simulator.
 * Same bottle + same weather + same format/concentration always yields
 * the same opening, heart and drydown profile. Pure function, no clock,
 * no randomness. Inputs mirror the catalogue fields already in the web DB
 * (accords, notes, longevity, sillage, day/night, is_attar_ctx).
 */
export interface WearEvolutionInput {
  accords: WeightedTerm[];
  notesTop?: string[];
  notesHeart?: string[];
  notesBase?: string[];
  /** Raw catalogue average, 0..5 (0 = unknown, defaults to 3). */
  longevity: number;
  /** Raw catalogue average, 0..5 (0 = unknown, defaults to 2.5). */
  sillage: number;
  day: number;
  night: number;
  attarCtx?: boolean;
}

export interface WearWeather {
  apparentTemperatureC: number;
  humidityPercent: number;
  windSpeedKmh: number;
  isDay: boolean;
}

export interface WearPhase {
  title: string;
  label: string;
  intensity: number; // 0..100
  lines: string[];
}

export interface WearEvolution {
  opening: WearPhase;
  heart: WearPhase;
  drydown: WearPhase;
  recommendedSprays: number;
  unit: 'sprays' | 'dabs';
  longevityHours: number;
  summary: string;
}

const FRESH = ['citrus', 'aquatic', 'fresh', 'green', 'marine', 'ozonic', 'herbal'];
const HEAVY = ['amber', 'vanilla', 'powdery', 'animalic', 'leather', 'sweet', 'woody', 'oud', 'tobacco'];
const DELICATE = ['floral', 'white floral', 'powdery', 'musky', 'aldehyde'];

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const round1 = (v: number) => Math.round(v * 10) / 10;
const anyOf = (haystack: string, needles: string[]) => needles.some((n) => haystack.includes(n));
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

function tempLift(apparentC: number): number {
  if (apparentC >= 30) return 1.25;
  if (apparentC >= 25) return 1.12;
  if (apparentC >= 20) return 1.0;
  if (apparentC >= 12) return 0.88;
  return 0.75;
}

export function simulateWearEvolution(
  perfume: WearEvolutionInput,
  weather: WearWeather,
  format: 'SPRAY' | 'ATTAR',
  concentration: string,
): WearEvolution {
  const lon = perfume.longevity > 0 ? perfume.longevity : 3;
  const sil = perfume.sillage > 0 ? perfume.sillage : 2.5;
  const accords = perfume.accords.length > 0 ? perfume.accords : [{ name: 'soft scent', score: 50 }];
  const topNames = accords.slice(0, 3).map((a) => a.name.toLowerCase());
  const top1 = topNames[0];
  const topJoin = topNames.join(' ');
  const baseNames = accords.slice(-3).map((a) => a.name.toLowerCase());
  const isFresh = anyOf(topJoin, FRESH);
  const isHeavy = anyOf(topJoin, HEAVY);
  const isDelicate = anyOf(topJoin, DELICATE);
  const attar = format === 'ATTAR' || perfume.attarCtx === true;
  const lift = tempLift(weather.apparentTemperatureC);

  // Practical application count from sillage bands (+1 in strong wind).
  let sprays = sil <= 2.2 ? 4 : sil <= 2.8 ? 3 : 2;
  if (weather.windSpeedKmh >= 22) sprays = Math.min(4, sprays + 1);
  const unit: 'sprays' | 'dabs' = attar ? 'dabs' : 'sprays';

  // Opening: top accord volatility at today's temp and humidity.
  // Alcohol sprays lift fast; attar oil blooms slower and rounder.
  let openingIntensity = 62 * lift * (attar ? 0.88 : 1.12);
  if (weather.humidityPercent >= 75 && isFresh) openingIntensity *= 1.18;
  if (weather.humidityPercent >= 75 && isHeavy) openingIntensity *= 0.9;
  if (weather.humidityPercent <= 35 && isHeavy) openingIntensity *= 1.08;
  openingIntensity = clamp(Math.round(openingIntensity), 5, 100);

  const openingNotes = (perfume.notesTop ?? []).slice(0, 2);
  const openingLead = openingNotes.length > 0 ? openingNotes.map(cap).join(' and ') : cap(top1);
  const openingLines = [
    attar
      ? `Oil bloom starts close on skin. ${openingLead} opens slowly and rounds out over 15 minutes.`
      : `Alcohol lift throws ${openingLead} bright in the first minutes at ${Math.round(weather.apparentTemperatureC)} degrees.`,
    weather.humidityPercent >= 75
      ? `High humidity ${isFresh ? 'amplifies the fresh opening' : 'softens the top edge'} today.`
      : weather.apparentTemperatureC >= 28
        ? `Heat speeds the volatile top notes, so the opening peaks fast.`
        : `Cooler air holds the opening back, so it reads softer at first.`,
  ];

  // Heart: core accord aura at the bottle sillage in today's humidity/wind.
  let heartIntensity = sil * 16 + sprays * 4 + (attar ? 2 : 0);
  if (weather.windSpeedKmh >= 25) heartIntensity -= isDelicate ? 14 : 6;
  if (weather.windSpeedKmh <= 6 && isHeavy) heartIntensity -= 6;
  if (weather.humidityPercent >= 75 && isHeavy) heartIntensity -= 8;
  if (weather.humidityPercent >= 75 && isFresh) heartIntensity += 6;
  heartIntensity = clamp(Math.round(heartIntensity), 5, 100);

  const heartLead = topNames.slice(0, 2).map(cap).join(' and ');
  const heartLines = [
    `${sprays} ${unit} hold a ${sil >= 3.2 ? 'room filling' : sil >= 2.6 ? 'clear arm length' : 'close, conversational'} aura from the ${heartLead} core.`,
    weather.windSpeedKmh >= 25
      ? `Wind at ${Math.round(weather.windSpeedKmh)} km/h carries the trail wider and thins the close aura.`
      : weather.humidityPercent >= 75
        ? `Humid air keeps the aura tight to skin, so reapplying is rarely needed.`
        : `Calm, balanced air lets the heart project exactly as rated.`,
  ];

  // Drydown: base accords on skin and fabric by longevity and day/night.
  const concBoost = ['Parfum', 'Extrait', 'Pure Oil', 'Attar'].includes(concentration) ? 0.8 : 0;
  const longevityHours = clamp(round1((lon / 5) * 12 + (attar ? 1.5 : 0) + concBoost), 3, 16);
  let drydownIntensity = 28 + lon * 9;
  if (isHeavy) drydownIntensity *= 1.08;
  if (weather.humidityPercent <= 35 && isFresh) drydownIntensity -= 6;
  drydownIntensity = clamp(Math.round(drydownIntensity), 5, 100);

  const dayTotal = perfume.day + perfume.night;
  const nightShare = dayTotal > 0 ? perfume.night / dayTotal : 0.5;
  const baseNotes = (perfume.notesBase ?? []).slice(0, 2);
  const baseLead = baseNotes.length > 0 ? baseNotes.map(cap).join(' and ') : baseNames.map(cap).join(', ');
  const drydownLines = [
    `After 4 hours the ${baseLead} base stays on skin and fabric for about ${longevityHours.toFixed(1)} hours total.`,
    nightShare >= 0.55
      ? `Wearers rate this bottle evening leaning, so the trail reads best after dark.`
      : nightShare <= 0.45
        ? `Wearers rate this bottle daytime leaning, so the trail reads freshest by day.`
        : `Day and night wearers split evenly on this bottle.`,
  ];

  return {
    opening: { title: 'First 15 min', label: 'Opening on skin', intensity: openingIntensity, lines: openingLines },
    heart: { title: '1 to 3 hrs', label: 'Heart & Projection Aura', intensity: heartIntensity, lines: heartLines },
    drydown: { title: '4+ hrs', label: 'Drydown & Skin/Fabric Trail', intensity: drydownIntensity, lines: drydownLines },
    recommendedSprays: sprays,
    unit,
    longevityHours,
    summary: `Lasts about ${longevityHours.toFixed(1)} hours · ${sprays} ${unit} recommended today`,
  };
}
