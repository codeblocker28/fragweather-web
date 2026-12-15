import type { WorkerResponse } from '../workers/catalogue.worker';
import type { SearchHit, WebPerfume } from './catalogueDecode';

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

function rpc<T>(msg: Record<string, unknown>): Promise<T> {
  const w = getWorker();
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    w.postMessage({ ...msg, id });
  });
}

let initPromise: Promise<import('../workers/catalogue.worker').InitPayload> | null = null;

/** Boots the worker (fetch+gunzip or IndexedDB cache, then FTS build). Idempotent. */
export function initCatalogue() {
  initPromise ??= rpc({ type: 'init' });
  return initPromise;
}

/** Sanitized prefix search (worker-side); empty query returns most-voted. */
export function searchCatalogue(query: string, limit = 50): Promise<SearchHit[]> {
  return rpc({ type: 'search', query, limit });
}

/** Full decoded perfume by id, or null. */
export function getPerfumeById(perfumeId: number): Promise<WebPerfume | null> {
  return rpc({ type: 'getById', perfumeId });
}

/** Most-voted catalogue slice for the All screen (offset paging). */
export function getPopularPage(offset: number, limit = 50): Promise<SearchHit[]> {
  return rpc({ type: 'page', offset, limit });
}
