import { db, type WardrobeRecord } from './dexieDb';

/**
 * Wardrobe CRUD + JSON backup/restore over the Dexie `wardrobe` store
 * (mirrors Android Room v3 `wardrobe_items`). Handles catalogue sprays,
 * custom sprays, and custom attars/oils (`format: 'ATTAR'`).
 */
export type WardrobeInput = Omit<WardrobeRecord, 'id'>;

const VALID_FORMATS = new Set(['SPRAY', 'ATTAR']);
const VALID_SEASONS = new Set(['ALL_SEASON', 'WINTER', 'SPRING', 'SUMMER', 'FALL', 'AUTUMN']);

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
  if (typeof o.name !== 'string' || o.name.trim() === '') return fail('missing/empty name');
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
  return {
    perfumeId: o.perfumeId,
    name: o.name.trim(),
    brand: typeof o.brand === 'string' ? o.brand : '',
    format,
    concentration: typeof o.concentration === 'string' && o.concentration ? o.concentration : 'EDP',
    sizeMl,
    customAccords: typeof o.customAccords === 'string' ? o.customAccords : '',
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
