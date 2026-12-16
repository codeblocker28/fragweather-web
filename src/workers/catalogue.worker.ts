/// <reference lib="webworker" />
/**
 * Catalogue Web Worker: owns sql.js (WASM at /wasm/sql-wasm.wasm), the
 * decompressed DB bytes, the terms vocabulary, and an in-memory FTS4
 * index built on first boot. The main thread talks via typed RPC
 * (see src/lib/catalogue.ts) so search/decode never block the UI.
 *
 * Startup: decompressed bytes are cached in IndexedDB (`binaryCache`,
 * Dexie v2) keyed by web-DB schema version — repeat visits skip the
 * fetch + gunzip entirely and open offline.
 *
 * Search note: the installed sql.js build DOES include FTS4
 * (SQLite 3.54.1, verified) and handles unquoted `token* AND token*`
 * prefix queries across columns — unlike the Android Porter quirk.
 * Queries are still strictly sanitized to [a-z0-9 ] tokens (operators
 * ", -, *, OR, AND, NOT, NEAR stripped), so MATCH input can never
 * throw or inject. Any residual SQLite error falls back to LIKE.
 */
import initSqlJs, { type SqlValue } from 'sql.js';
import { db as idb } from '../lib/dexieDb';
import {
  MAX_DB_BYTES,
  MAX_GZ_BYTES,
  buildFtsMatch,
  decodeAccords,
  decompressGzipCapped,
  escapeLikePattern,
  hasGzipMagic,
  hasSqliteHeader,
  readResponseCapped,
  sanitizeQuery,
  rowToPerfume,
  type SearchHit,
  type WebPerfume,
} from '../lib/catalogueDecode';

export { sanitizeQuery } from '../lib/catalogueDecode';

const WEB_DB_SCHEMA_VERSION = 3; // v3: collection column + raw REAL longevity/sillage averages
const CACHE_KEY = 'perfumes.db.v3';

export type WorkerRequest =
  | { id: number; type: 'init' }
  | { id: number; type: 'search'; query: string; limit?: number }
  | { id: number; type: 'page'; offset: number; limit?: number }
  | { id: number; type: 'getById'; perfumeId: number }
  | { id: number; type: 'family'; perfumeId: number };

export type WorkerResponse =
  | { id: number; ok: true; payload: unknown }
  | { id: number; ok: false; error: string };

export interface InitPayload {
  rowCount: number;
  fromCache: boolean;
  ftsReady: boolean;
  initMs: number;
}

let sqlDb: SqlValue | null = null;
let terms: Map<number, string> | null = null;
let brands: Map<number, string> | null = null;
let ftsReady = false;

async function loadDbBytes(force = false): Promise<{ bytes: Uint8Array; fromCache: boolean }> {
  if (!force) {
    try {
      const cached = await idb.binaryCache.get(CACHE_KEY);
      if (
        cached &&
        cached.schemaVersion === WEB_DB_SCHEMA_VERSION &&
        cached.bytes?.length &&
        cached.bytes.length <= MAX_DB_BYTES &&
        hasSqliteHeader(cached.bytes)
      ) {
        return { bytes: cached.bytes, fromCache: true };
      }
    } catch {
      /* IndexedDB unavailable (private mode etc.) — fall through to fetch. */
    }
  }
  let bytes: Uint8Array | undefined;
  try {
    const gz = await fetch(`/data/perfumes.db.gz?t=${Date.now()}`, { cache: 'no-store' });
    const gzType = gz.headers.get('content-type') ?? '';
    // Refuse captive-portal / HTML replies; bound compressed and inflated bytes.
    if (gz.ok && !/text\/html/i.test(gzType)) {
      const buf = await readResponseCapped(gz, MAX_GZ_BYTES);
      if (hasGzipMagic(buf)) {
        // Real gzip payload: decompress in-browser with a hard output cap.
        try {
          bytes = await decompressGzipCapped(buf, MAX_DB_BYTES);
        } catch {
          bytes = undefined; // truncated/corrupt/oversized gzip -> try raw fallback
        }
      } else {
        // Server/browser already decompressed the stream: buf is raw SQLite.
        bytes = buf;
      }
    }
  } catch {
    bytes = undefined; // oversized / HTML / network gz failure -> try raw fallback
  }
  if (!bytes) {
    const raw = await fetch(`/data/perfumes.db?t=${Date.now()}`, { cache: 'no-store' });
    const rawType = raw.headers.get('content-type') ?? '';
    if (!raw.ok || /text\/html/i.test(rawType)) throw new Error(`catalogue fetch failed: ${raw.status}`);
    bytes = await readResponseCapped(raw, MAX_DB_BYTES);
  }
  // Never cache or open anything that is not actually a SQLite database.
  if (!hasSqliteHeader(bytes)) {
    throw new Error('catalogue bytes are not a SQLite database');
  }
  try {
    await idb.binaryCache.put({
      key: CACHE_KEY,
      bytes,
      schemaVersion: WEB_DB_SCHEMA_VERSION,
      savedAt: Date.now(),
    });
  } catch {
    /* cache write is best-effort */
  }
  return { bytes, fromCache: false };
}

function loadDict(sql: SqlValue, table: string): Map<number, string> {
  const map = new Map<number, string>();
  for (const r of sql.exec(`SELECT id, name FROM ${table}`)[0]?.values ?? []) {
    map.set(r[0] as number, r[1] as string);
  }
  return map;
}

/** Build perfumes_fts(name, brand, accords) in memory. Idempotent. */
function buildFts(sql: SqlValue, termsMap: Map<number, string>, brandMap: Map<number, string>): boolean {
  try {
    sql.run('DROP TABLE IF EXISTS perfumes_fts');
    sql.run('CREATE VIRTUAL TABLE perfumes_fts USING fts4(name, brand, accords)');
    const rows = sql.exec('SELECT id, name, brand_id, accords FROM perfumes')[0]?.values ?? [];
    const stmt = sql.prepare('INSERT INTO perfumes_fts(rowid, name, brand, accords) VALUES (?, ?, ?, ?)');
    sql.run('BEGIN');
    for (const r of rows) {
      const accordText = decodeAccords((r[3] as string) ?? '', termsMap)
        .map((a) => a.name)
        .join(' ');
      stmt.bind([r[0] as number, r[1] as string, brandMap.get(r[2] as number) ?? '', accordText]);
      stmt.step();
      stmt.reset();
    }
    sql.run('COMMIT');
    stmt.free();
    return true;
  } catch {
    try { sql.run('ROLLBACK'); } catch { /* noop */ }
    return false;
  }
}

async function handleInit(): Promise<InitPayload> {
  const started = Date.now();
  // Boot in parallel: WASM engine init overlaps the IndexedDB/network
  // fetch + gunzip, so cold-start readiness is max(wasm, db) not sum.
  const sqlPromise = initSqlJs({
    locateFile: () => new URL('/wasm/sql-wasm.wasm', self.location.origin).href,
  }).catch(() => {
    throw new Error('catalogue WASM engine failed to initialize');
  });
  let opened = await loadDbBytes(false);
  let SQL: Awaited<ReturnType<typeof initSqlJs>>;
  try {
    SQL = await sqlPromise;
  } catch (e) {
    throw e instanceof Error ? e : new Error('catalogue WASM engine failed to initialize');
  }
  try {
    sqlDb = new SQL.Database(opened.bytes);
  } catch {
    // Corrupt cached blob: evict and re-seed from the network once.
    try {
      await idb.binaryCache.delete(CACHE_KEY);
    } catch {
      /* best effort */
    }
    opened = await loadDbBytes(true);
    sqlDb = new SQL.Database(opened.bytes);
  }
  const { fromCache } = opened;
  // Read-only tuning for sql.js: in-memory temp store, no mmap (unsupported
  // in WASM anyway), ~4MB page cache — fast queries without bloat.
  try {
    sqlDb.exec('PRAGMA temp_store=MEMORY; PRAGMA mmap_size=0; PRAGMA cache_size=-4000;');
  } catch {
    /* older sql.js builds may reject a pragma; tuning is best-effort */
  }
  detectDayNightColumns(sqlDb);
  terms = loadDict(sqlDb, 'terms');
  brands = loadDict(sqlDb, 'brands');
  ftsReady = buildFts(sqlDb, terms, brands);
  const rowCount = (sqlDb.exec('SELECT COUNT(*) FROM perfumes')[0]?.values[0]?.[0] as number) ?? 0;
  if (rowCount <= 0) throw new Error('catalogue database returned 0 rows');
  return { rowCount, fromCache, ftsReady, initMs: Date.now() - started };
}


function toHit(row: Record<string, unknown>, termsMap: Map<number, string>): SearchHit {
  return {
    id: row.id as number,
    name: row.name as string,
    brand: row.brand as string,
    year: (row.year as number | null) ?? null,
    rating: (row.rating_x100 as number) / 100,
    voteCount: row.vote_count as number,
    accords: decodeAccords(row.accords as string, termsMap).slice(0, 3),
    winter: row.winter as number,
    spring: row.spring as number,
    summer: row.summer as number,
    autumn: row.autumn as number,
    people: row.people as number,
    longevity: (row.longevity_avg as number) ?? ((row.longevity_x10 as number) ?? 0) / 10,
    sillage: (row.sillage_avg as number) ?? ((row.sillage_x10 as number) ?? 0) / 10,
    day: (row.day as number) ?? 0,
    night: (row.night as number) ?? 0,
  };
}

/**
 * Schema resilience: older cached/deployed DB blobs may lack the day/night
 * columns (added for occasion fit). Detect once at open via PRAGMA and
 * fall back to neutral 0.5 shares so `no such column: p.day` can never
 * crash Catalogue queries again.
 */
let daySelect = '0.5 AS day';
let nightSelect = '0.5 AS night';
let longevitySelect = '0 AS longevity_avg';
let sillageSelect = '0 AS sillage_avg';
let attarCtxRaw = '0';

function detectDayNightColumns(sql: SqlValue): void {
  try {
    const cols = (sql.exec('PRAGMA table_info(perfumes)')[0]?.values ?? []).map((r) => String(r[1]));
    if (cols.includes('day')) daySelect = 'p.day AS day';
    if (cols.includes('night')) nightSelect = 'p.night AS night';
    if (cols.includes('longevity_avg')) longevitySelect = 'p.longevity_avg AS longevity_avg';
    else if (cols.includes('longevity_x10')) longevitySelect = 'p.longevity_x10 / 10.0 AS longevity_avg';
    if (cols.includes('sillage_avg')) sillageSelect = 'p.sillage_avg AS sillage_avg';
    else if (cols.includes('sillage_x10')) sillageSelect = 'p.sillage_x10 / 10.0 AS sillage_avg';
    if (cols.includes('is_attar_ctx')) attarCtxRaw = 'p.is_attar_ctx';
  } catch {
    /* keep neutral defaults */
  }
}

function hitCols(): string {
  return (
    'p.id, p.name, b.name AS brand, p.year, p.rating_x100, p.vote_count, p.accords, p.winter, p.spring, p.summer, p.autumn, p.people, ' +
    `${longevitySelect}, ${sillageSelect}, ${daySelect}, ${nightSelect}`
  );
}

function hitSql(): string {
  return `SELECT ${hitCols()} FROM perfumes p JOIN brands b ON b.id = p.brand_id`;
}

function handleSearch(query: string, limit = 50): SearchHit[] {
  if (!sqlDb || !terms) throw new Error('catalogue not initialized');
  const lim = Math.max(1, Math.min(200, Math.floor(limit) || 50));
  const tokens = sanitizeQuery(query ?? '');

  const popular = (): SearchHit[] => {
    const stmt = sqlDb!.prepare(`${hitSql()} ORDER BY p.vote_count DESC LIMIT ?`);
    stmt.bind([lim]);
    const out: SearchHit[] = [];
    while (stmt.step()) out.push(toHit(stmt.getAsObject(), terms!));
    stmt.free();
    return out;
  };

  if (tokens.length === 0) return popular();

  if (ftsReady) {
    try {
      // Tokens are validated [a-z0-9]+ above AND bound as a parameter.
      const stmt = sqlDb.prepare(
        `SELECT ${hitCols()}
         FROM perfumes_fts f JOIN perfumes p ON p.id = f.rowid
         JOIN brands b ON b.id = p.brand_id
         WHERE f.perfumes_fts MATCH ?
         ORDER BY p.vote_count DESC LIMIT ?`,
      );
      stmt.bind([buildFtsMatch(tokens), lim]);
      const out: SearchHit[] = [];
      while (stmt.step()) out.push(toHit(stmt.getAsObject(), terms));
      stmt.free();
      if (out.length > 0) return out;
      // FTS matched nothing (rare tokens/colloquial names): LIKE fallback below.
    } catch {
      /* fall through to LIKE */
    }
  }

  // LIKE fallback: every token must appear in name or brand
  // (accords are term ids here, so name/brand only — good enough fallback).
  const like = tokens.map(
    () => `(lower(p.name) LIKE ? ESCAPE '\\' OR lower(b.name) LIKE ? ESCAPE '\\')`,
  );
  const stmt = sqlDb.prepare(
    `${hitSql()} WHERE ${like.join(' AND ')} ORDER BY p.vote_count DESC LIMIT ?`,
  );
  const params: unknown[] = [];
  for (const t of tokens) {
    const pattern = `%${escapeLikePattern(t)}%`;
    params.push(pattern, pattern);
  }
  params.push(lim);
  stmt.bind(params);
  const out: SearchHit[] = [];
  while (stmt.step()) out.push(toHit(stmt.getAsObject(), terms));
  stmt.free();
  return out;
}

function handlePage(offset: number, limit = 50): SearchHit[] {
  if (!sqlDb || !terms) throw new Error('catalogue not initialized');
  const lim = Math.max(1, Math.min(500, Math.floor(limit) || 50));
  const off = Math.max(0, Math.floor(offset) || 0);
  const stmt = sqlDb.prepare(`${hitSql()} ORDER BY p.vote_count DESC LIMIT ? OFFSET ?`);
  stmt.bind([lim, off]);
  const out: SearchHit[] = [];
  while (stmt.step()) out.push(toHit(stmt.getAsObject(), terms));
  stmt.free();
  return out;
}

function detailSql(): string {
  return `
  SELECT p.id, p.name, b.name AS brand, ${attarCtxRaw} AS attar_ctx, g.name AS gender, p.year,
         p.rating_x100, p.vote_count, ${longevitySelect}, ${sillageSelect},
         p.price_value_x10, p.winter, p.spring, p.summer, p.autumn, ${daySelect}, ${nightSelect},
         p.people, p.accords, p.notes_top, p.notes_middle, p.notes_base, p.perfumers
  FROM perfumes p
  JOIN brands b ON b.id = p.brand_id
  JOIN genders g ON g.id = p.gender_id`;
}

function handleGetById(perfumeId: number): WebPerfume | null {
  if (!sqlDb || !terms) throw new Error('catalogue not initialized');
  const stmt = sqlDb.prepare(`${detailSql()} WHERE p.id = ?`);
  stmt.bind([perfumeId]);
  const has = stmt.step();
  const row = has ? stmt.getAsObject() : null;
  stmt.free();
  return row ? rowToPerfume(row, terms) : null;
}

/** Raw sibling rows (same brand) for concentration family resolution on the main thread. */
function handleFamily(perfumeId: number): { id: number; name: string; brand: string; collection: string; attarCtx: boolean }[] {
  if (!sqlDb) throw new Error('catalogue not initialized');
  const t = sqlDb.prepare('SELECT brand_id FROM perfumes WHERE id = ?');
  t.bind([perfumeId]);
  const has = t.step();
  const brandId = has ? (t.getAsObject().brand_id as number) : null;
  t.free();
  if (brandId == null) return [];
  const stmt = sqlDb.prepare(
    `SELECT p.id, p.name, b.name AS brand, '' AS collection, ${attarCtxRaw} AS attar_ctx
     FROM perfumes p JOIN brands b ON b.id = p.brand_id
     WHERE p.brand_id = ? ORDER BY p.id`,
  );
  stmt.bind([brandId]);
  const out: { id: number; name: string; brand: string; collection: string; attarCtx: boolean }[] = [];
  while (stmt.step()) {
    const r = stmt.getAsObject();
    out.push({
      id: r.id as number,
      name: r.name as string,
      brand: r.brand as string,
      collection: (r.collection as string) ?? '',
      attarCtx: (r.attar_ctx as number) === 1,
    });
  }
  stmt.free();
  return out;
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  try {
    let payload: unknown;
    switch (req.type) {
      case 'init':
        payload = await handleInit();
        break;
      case 'search':
        payload = handleSearch(req.query, req.limit);
        break;
      case 'page':
        payload = handlePage(req.offset, req.limit);
        break;
      case 'getById':
        payload = handleGetById(req.perfumeId);
        break;
      case 'family':
        payload = handleFamily(req.perfumeId);
        break;
    }
    (self as unknown as Worker).postMessage({ id: req.id, ok: true, payload } satisfies WorkerResponse);
  } catch (err) {
    (self as unknown as Worker).postMessage({
      id: req?.id ?? -1,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    } satisfies WorkerResponse);
  }
};
