import { db, type WardrobeRecord } from './dexieDb';

/**
 * Wardrobe CRUD + JSON backup/restore over the Dexie `wardrobe` store
 * (mirrors Android Room v3 `wardrobe_items`). Handles catalogue sprays,
 * custom sprays, and custom attars/oils (`format: 'ATTAR'`).
 */
export type WardrobeInput = Omit<WardrobeRecord, 'id'>;

const VALID_FORMATS = new Set(['SPRAY', 'ATTAR']);
const VALID_SEASONS = new Set(['ALL_SEASON', 'WINTER', 'SPRING', 'SUMMER', 'FALL', 'AUTUMN']);
const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const MAX_IMPORT_ITEMS = 5000;
const MAX_NAME_LEN = 120;
const MAX_BRAND_LEN = 80;
const MAX_CONCENTRATION_LEN = 32;
const MAX_ACCORDS_LEN = 512;

const cleanText = (s: string, max: number): string =>
  s.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

export async function addToWardrobe(input: WardrobeInput): Promise<number> {
  const record: WardrobeRecord = {
    ...input,
    addedAt: input.addedAt ?? Date.now(),
  };
  return db.wardrobe.add(record) as Promise<number>;
}

export async function removeFromWardrobe(id: number): Promise<void> {
  await db.wardrobe.delete(id);
}

export async function getWardrobe(): Promise<WardrobeRecord[]> {
  return db.wardrobe.orderBy('addedAt').toArray();
}

export async function clearWardrobe(): Promise<void> {
  await db.wardrobe.clear();
}

export async function isInWardrobe(perfumeId: number): Promise<boolean> {
  return (await db.wardrobe.where('perfumeId').equals(perfumeId).count()) > 0;
}

// ---------------------------------------------------------------------------
// JSON backup / restore
// ---------------------------------------------------------------------------

export interface WardrobeBackupFile {
  app: 'fragweather-web';
  version: 1;
  exportedAt: string; // ISO timestamp
  items: WardrobeRecord[];
}

export async function exportWardrobeJSON(): Promise<string> {
  const items = await getWardrobe();
  const file: WardrobeBackupFile = {
    app: 'fragweather-web',
    version: 1,
    exportedAt: new Date().toISOString(),
    items,
  };
  return JSON.stringify(file, null, 2);
}

/** Downloads the backup as fragweather-wardrobe.json (browser helper). */
export async function downloadWardrobeBackup(): Promise<void> {
  const json = await exportWardrobeJSON();
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `fragweather-wardrobe-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export interface ImportResult {
  imported: number;
  skipped: number;
  errors: string[];
}

function validateItem(raw: unknown, index: number, errors: string[]): WardrobeRecord | null {
  const fail = (msg: string) => {
    errors.push(`item ${index}: ${msg}`);
    return null;
  };
  if (typeof raw !== 'object' || raw === null) return fail('not an object');
  const o = raw as Record<string, unknown>;
  if (typeof o.name !== 'string' || cleanText(o.name, MAX_NAME_LEN) === '') return fail('missing/empty name');
  if (typeof o.perfumeId !== 'number' || !Number.isInteger(o.perfumeId) || o.perfumeId < 0) {
    return fail('perfumeId must be a non-negative integer');
  }
  const format = typeof o.format === 'string' && VALID_FORMATS.has(o.format) ? o.format : 'SPRAY';
  const primarySeason =
    typeof o.primarySeason === 'string' && VALID_SEASONS.has(o.primarySeason)
      ? o.primarySeason
      : 'ALL_SEASON';
  const sizeMl =
    o.sizeMl === null || o.sizeMl === undefined
      ? null
      : typeof o.sizeMl === 'number' && Number.isFinite(o.sizeMl)
        ? o.sizeMl
        : null;
  // Explicit field picks + length bounds: never copy unknown keys, so
  // __proto__ / constructor / extra payload fields cannot reach IndexedDB.
  return {
    perfumeId: o.perfumeId,
    name: cleanText(o.name, MAX_NAME_LEN),
    brand: typeof o.brand === 'string' ? cleanText(o.brand, MAX_BRAND_LEN) : '',
    format,
    concentration:
      typeof o.concentration === 'string' && cleanText(o.concentration, MAX_CONCENTRATION_LEN)
        ? cleanText(o.concentration, MAX_CONCENTRATION_LEN)
        : 'EDP',
    sizeMl,
    customAccords:
      typeof o.customAccords === 'string'
        ? o.customAccords.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, MAX_ACCORDS_LEN)
        : '',
    primarySeason,
    addedAt: typeof o.addedAt === 'number' && Number.isFinite(o.addedAt) ? o.addedAt : Date.now(),
  };
}

/**
 * Imports a backup JSON string. Accepts either the exported wrapper
 * `{app, version, items}` or a bare items array. Invalid items are
 * skipped (counted in `skipped`, reasons in `errors`) — never throws
 * on per-item problems; throws only on unparseable/non-object input.
 */
export async function importWardrobeJSON(json: string): Promise<ImportResult> {
  if (typeof json !== 'string' || json.length > MAX_IMPORT_BYTES) {
    throw new Error('import failed: file too large');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('import failed: not valid JSON');
  }
  const itemsRaw: unknown[] = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { items?: unknown }).items)
      ? ((parsed as { items: unknown[] }).items)
      : [];
  if (itemsRaw.length > MAX_IMPORT_ITEMS) {
    throw new Error('import failed: too many items');
  }

  const errors: string[] = [];
  const valid: WardrobeRecord[] = [];
  itemsRaw.forEach((raw, i) => {
    const v = validateItem(raw, i, errors);
    if (v) valid.push(v);
  });

  await db.transaction('rw', db.wardrobe, async () => {
    for (const item of valid) await db.wardrobe.add(item);
  });

  return { imported: valid.length, skipped: itemsRaw.length - valid.length, errors };
}
