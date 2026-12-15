import type { WorkerResponse } from '../workers/catalogue.worker';
import type { SearchHit, WebPerfume } from './catalogueDecode';
import { db as idb } from './dexieDb';

export type { SearchHit, WebPerfume } from './catalogueDecode';
export type { InitPayload } from '../workers/catalogue.worker';

/**
 * Main-thread client for the catalogue Web Worker (typed RPC).
 * The worker owns sql.js + FTS4 + the IndexedDB binary cache; this
 * facade is a set of Promises correlated by request id.
 */
let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('../workers/catalogue.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const { id, ok } = e.data;
      const entry = pending.get(id);
      if (!entry) return;
      pending.delete(id);
      if (ok) entry.resolve(e.data.payload);
      else entry.reject(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      const err = new Error(`catalogue worker error: ${e.message}`);
      for (const { reject } of pending.values()) reject(err);
      pending.clear();
    };
  }
  return worker;
}

function rpc<T>(msg: Record<string, unknown>, timeoutMs = 30_000): Promise<T> {
  const w = getWorker();
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      if (pending.delete(id)) {
        reject(new Error(`catalogue worker timed out waiting for ${String(msg.type)}`));
      }
    }, timeoutMs);
    pending.set(id, {
      resolve: (v: unknown) => {
        clearTimeout(timer);
        resolve(v as T);
      },
      reject: (e: Error) => {
        clearTimeout(timer);
        reject(e);
      },
    });
    w.postMessage({ ...msg, id });
  });
}

let initPromise: Promise<import('../workers/catalogue.worker').InitPayload> | null = null;

/** Boots the worker (fetch+gunzip or IndexedDB cache, then FTS build). Idempotent. */
export function initCatalogue() {
  initPromise ??= rpc({ type: 'init' }, 90_000);
  return initPromise;
}

/** Terminates the worker and rejects anything still in flight. */
export function resetCatalogue(): void {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  const err = new Error('catalogue worker restarted');
  for (const { reject } of pending.values()) reject(err);
  pending.clear();
  initPromise = null;
}

/**
 * Clears cached catalogue DB blobs (current v2 key + legacy v1 key) so the
 * next init re-seeds from the network. Keys must match catalogue.worker.ts.
 */
export async function clearCatalogueCache(): Promise<void> {
  try {
    const rows = await idb.binaryCache.toArray();
    const keys = rows.map((r) => r.key).filter((k) => k.startsWith('perfumes.db'));
    if (keys.length > 0) await idb.binaryCache.bulkDelete(keys);
  } catch {
    /* best effort */
  }
}

/** Full recovery path for the UI Retry button: restart worker, purge cache, re-init. */
export async function retryCatalogueLoad(): Promise<import('../workers/catalogue.worker').InitPayload> {
  resetCatalogue();
  await clearCatalogueCache();
  return initCatalogue();
}

/** Sanitized prefix search (worker-side); empty query returns most-voted. */
export function searchCatalogue(query: string, limit = 50): Promise<SearchHit[]> {
  return rpc({ type: 'search', query, limit });
}

/** Full decoded perfume by id, or null. */
export function getPerfumeById(perfumeId: number): Promise<WebPerfume | null> {
  return rpc({ type: 'getById', perfumeId });
}

export interface FamilyRowData {
  id: number;
  name: string;
  brand: string;
  collection: string;
  attarCtx: boolean;
}

/** Raw same-brand sibling rows for concentration family resolution (see concentrations.ts). */
export function getConcentrationFamily(perfumeId: number): Promise<FamilyRowData[]> {
  return rpc({ type: 'family', perfumeId });
}

/** Most-voted catalogue slice for the All screen (offset paging). */
export function getPopularPage(offset: number, limit = 50): Promise<SearchHit[]> {
  return rpc({ type: 'page', offset, limit });
}
