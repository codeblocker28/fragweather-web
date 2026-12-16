import { useEffect, useMemo, useState } from 'react';
import { Chip, IconCheck, IconPlus, IconSearch, IconStar, IconX, Monogram, ScoreRing, TestSprayButton, WearEvolutionCard, fmt, trackGlow } from './ui';
import { useDebounced } from '../lib/hooks';
import { getPopularPage, searchCatalogue, type SearchHit } from '../lib/catalogue';
import { score } from '../lib/scoring';
import { OCCASIONS, blendedTotal, formatDelta, occasionFit, type OccasionId } from '../lib/occasion';
import { concentrationLabel, isAttarProduct } from '../lib/concentrations';
import type { Weather } from '../api/weather';
import type { CommunityCalibration } from '../lib/communityCalibration';
import type { WardrobeRecord } from '../lib/dexieDb';

export function todayScore(
  hit: SearchHit,
  weather: Weather | null,
  calibration: CommunityCalibration | null,
  occasion: OccasionId,
): number | null {
  if (!weather) return null;
  const w = score(hit, weather, new Date(), calibration).total;
  if (occasion === 'ALL') return w;
  return blendedTotal(w, occasionFit(occasion, hit, hit.accords, false, weather).fit);
}

export function HitCard(props: {
  hit: SearchHit;
  weather: Weather | null;
  calibration: CommunityCalibration | null;
  occasion: OccasionId;
  inWardrobe: boolean;
  onOpen: () => void;
  onToggle: () => void;
}) {
  const { hit } = props;
  const [showEvolution, setShowEvolution] = useState(false);
  const pct = todayScore(hit, props.weather, props.calibration, props.occasion);
  const delta =
    pct !== null && props.occasion !== 'ALL' && props.weather
      ? pct - score(hit, props.weather, new Date(), props.calibration).total
      : 0;
  return (
    <article
      onClick={props.onOpen}
      onPointerMove={trackGlow}
      className="lift-card glow-card w-full min-w-0 max-w-full cursor-pointer rounded-card border border-line bg-panel p-4 hover:border-accent/40"
    >
      <div className="flex items-start gap-3">
        <Monogram text={hit.brand} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="min-w-0 truncate text-[16px] font-semibold">{hit.name}</h3>
            {pct !== null && (
              <span className="tnum shrink-0 rounded-full bg-accent px-2.5 py-1 text-[11px] font-semibold text-canvas">
                {pct}% today{props.occasion !== 'ALL' ? ` · ${OCCASIONS.find((o) => o.id === props.occasion)?.label ?? ''} ${formatDelta(delta)}` : ''}
              </span>
            )}
          </div>
          <p className="truncate text-[12px] text-sub">
            {hit.brand}
            {hit.year ? ` · ${hit.year}` : ''}
          </p>
          <p className="tnum mt-1 flex items-center gap-1 text-[12px] text-sub">
            <IconStar /> {hit.rating.toFixed(2)} · {fmt(hit.voteCount)} votes
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {hit.accords.map((a) => (
              <Chip key={a.name}>{a.name}</Chip>
            ))}
            <div
              className="ml-auto"
              onClick={(e) => {
                e.stopPropagation();
                setShowEvolution((v) => !v);
              }}
            >
              <TestSprayButton accordNames={hit.accords.map((a) => a.name)} label="Test Spray" />
            </div>
          </div>
          {showEvolution && props.weather && (
            <div onClick={(e) => e.stopPropagation()}>
              <WearEvolutionCard
                input={{
                  accords: hit.accords,
                  longevity: hit.longevity,
                  sillage: hit.sillage,
                  day: hit.day,
                  night: hit.night,
                  attarCtx: isAttarProduct({ name: hit.name, brand: hit.brand, collection: '' }),
                }}
                weather={props.weather}
                format={isAttarProduct({ name: hit.name, brand: hit.brand, collection: '' }) ? 'ATTAR' : 'SPRAY'}
                concentration={concentrationLabel({ name: hit.name, brand: hit.brand, collection: '' })}
              />
            </div>
          )}
        </div>
        <button
          onClick={(e) => {
            e.stopPropagation();
            props.onToggle();
          }}
          aria-label={props.inWardrobe ? `Remove ${hit.name}` : `Add ${hit.name} to wardrobe`}
          className={`mt-0.5 shrink-0 rounded-full border p-2 transition active:scale-[0.98] ${
            props.inWardrobe ? 'border-accent bg-accent text-canvas' : 'border-line bg-overlay text-accent hover:border-accent/50'
          }`}
        >
          {props.inWardrobe ? <IconCheck /> : <IconPlus />}
        </button>
      </div>
    </article>
  );
}

export function SkeletonCards({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-2.5" aria-label="Loading">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-card border border-line bg-panel p-4">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 animate-pulse rounded-chip bg-overlay" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-2/5 animate-pulse rounded bg-overlay" />
              <div className="h-3 w-3/5 animate-pulse rounded bg-overlay" />
            </div>
            <div className="h-7 w-16 animate-pulse rounded-full bg-overlay" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function CatalogueLoading() {
  return (
    <div className="mt-8">
      <div className="flex flex-col items-center gap-3 rounded-outer border border-line bg-panel p-8 text-center">
        <div className="h-9 w-9 animate-spin rounded-full border-[3px] border-overlay border-t-accent" />
        <p className="text-[15px] font-semibold">Indexing 140,228 fragrances...</p>
        <p className="tnum text-[12px] text-sub">perfumes.db.gz · 140,228 fragrances · downloads once, then fully offline</p>
      </div>
      <div className="mt-3">
        <SkeletonCards count={3} />
      </div>
    </div>
  );
}

export function CatalogueView(props: {
  ready: boolean;
  error: string | null;
  rowCount: number;
  weather: Weather | null;
  calibration: CommunityCalibration | null;
  occasion: OccasionId;
  wardrobe: WardrobeRecord[];
  retryNonce: number;
  onRetryCatalogue: () => void;
  onOpenPerfume: (id: number) => void;
  onToggleWardrobe: (hit: SearchHit) => void;
}) {
  const [query, setQuery] = useState('');
  const debounced = useDebounced(query, 150);
  const [items, setItems] = useState<SearchHit[]>([]);
  const [pool, setPool] = useState<SearchHit[]>([]);
  const [poolError, setPoolError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const searching = debounced.trim().length > 0;

  useEffect(() => {
    if (!props.ready || !searching) return;
    let cancelled = false;
    setLoading(true);
    void searchCatalogue(debounced.trim(), 100)
      .then((r) => {
        if (!cancelled) setItems(r);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debounced, props.ready, searching]);

  // Default shelf pool: top voted candidates, re ranked by live weather below.
  useEffect(() => {
    if (!props.ready || searching) return;
    let cancelled = false;
    setLoading(true);
    void getPopularPage(0, 200)
      .then((r) => {
        if (cancelled) return;
        setPool(r);
        setHasMore(r.length === 200);
        if (r.length === 0) {
          setPoolError('Catalogue returned no fragrances. The cached database may be damaged.');
        } else {
          setPoolError(null);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setPool([]);
          setPoolError(e instanceof Error ? e.message : String(e));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [props.ready, searching, props.retryNonce]);

  const shelf = useMemo(() => {
    if (!props.weather) return pool.slice(0, 50);
    return pool
      .map((h) => ({ h, s: todayScore(h, props.weather, props.calibration, props.occasion) ?? -1 }))
      .sort((a, b) => b.s - a.s)
      .slice(0, 40)
      .map((x) => x.h);
  }, [pool, props.weather, props.calibration, props.occasion]);

  const loadMore = async () => {
    if (loading || searching) return;
    setLoading(true);
    try {
      const r = await getPopularPage(pool.length, 200);
      setPool((prev) => [...prev, ...r]);
      setHasMore(r.length === 200);
    } catch {
      /* keep current shelf */
    } finally {
      setLoading(false);
    }
  };

  const inWardrobeIds = useMemo(() => new Set(props.wardrobe.map((r) => r.perfumeId)), [props.wardrobe]);

  return (
    <div>
      <p className="tnum text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">Offline catalogue</p>
      <h1 className="mt-1.5 text-[30px] font-semibold tracking-tight">Search fragrances</h1>
      <p className="tnum mt-1 text-[13px] text-sub">
        {fmt(props.rowCount)} fragrances · instant offline search
      </p>

      <div className="relative mt-5">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sub">
          <IconSearch />
        </span>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder='Try "Sauvage", "Dior", "vanilla"…'
          aria-label="Search fragrances"
          className="w-full rounded-full border border-line bg-panel py-3.5 pl-11 pr-10 text-[15px] text-ink shadow-sm outline-none placeholder:text-sub/70 focus:border-accent"
        />
        {query && (
          <button
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-sub transition hover:text-ink"
          >
            <IconX />
          </button>
        )}
      </div>

      {!props.ready && !props.error && <CatalogueLoading />}
      {props.error && (
        <div className="mt-6 rounded-card border border-red-400/40 bg-panel p-5 text-center">
          <p className="text-[14px] font-semibold text-red-400">Catalogue failed to load</p>
          <p className="mt-1 text-[12px] text-sub">{props.error} · Check your connection and reload.</p>
          <button
            onClick={props.onRetryCatalogue}
            className="mt-4 rounded-full bg-accent px-5 py-2.5 text-[13px] font-semibold text-canvas transition duration-300 ease-studio active:scale-[0.98]"
          >
            Retry Catalogue Load
          </button>
        </div>
      )}

      {props.ready && (
        <>
          <p className="tnum mt-6 text-[13px] font-medium text-sub" aria-live="polite">
            {loading && items.length === 0 && shelf.length === 0
              ? 'Searching…'
              : searching
                ? `${items.length} result${items.length === 1 ? '' : 's'} for “${debounced.trim()}”`
                : props.weather
                  ? `Top ${shelf.length} ranked by today's weather${props.occasion !== 'ALL' ? ` · ${OCCASIONS.find((o) => o.id === props.occasion)?.label ?? ''} occasion` : ''}`
                  : `Popular right now · ${shelf.length} loaded`}
          </p>
          <div className="mt-3">
            {loading && items.length === 0 ? (
              <SkeletonCards />
            ) : (
              <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2">
                {(searching ? items : shelf).map((hit) => (
                  <HitCard
                    key={hit.id}
                    hit={hit}
                    weather={props.weather}
                    calibration={props.calibration}
                    occasion={props.occasion}
                    inWardrobe={inWardrobeIds.has(hit.id)}
                    onOpen={() => props.onOpenPerfume(hit.id)}
                    onToggle={() => props.onToggleWardrobe(hit)}
                  />
                ))}
              </div>
            )}
            {loading && items.length > 0 && (
              <div className="flex justify-center py-4">
                <div className="h-7 w-7 animate-spin rounded-full border-[3px] border-overlay border-t-accent" />
              </div>
            )}
            {!loading && (searching ? items.length : shelf.length) === 0 && (
              poolError && !searching ? (
                <div className="rounded-card border border-red-400/40 bg-panel p-6 text-center">
                  <p className="text-[14px] font-semibold text-red-400">Catalogue could not load its fragrances</p>
                  <p className="tnum mt-1 text-[12px] text-sub">{poolError}</p>
                  <button
                    onClick={props.onRetryCatalogue}
                    className="mt-4 rounded-full bg-accent px-5 py-2.5 text-[13px] font-semibold text-canvas transition duration-300 ease-studio active:scale-[0.98]"
                  >
                    Retry Catalogue Load
                  </button>
                </div>
              ) : (
                <div className="rounded-card border border-line bg-panel p-6 text-center text-[14px] text-sub">
                  No matches{searching ? ` for “${debounced.trim()}”` : ''}. Try a fragrance or brand name.
                </div>
              )
            )}
            {!searching && hasMore && shelf.length > 0 && (
              <button
                onClick={() => void loadMore()}
                disabled={loading}
                className="mt-3 w-full rounded-full border border-line bg-panel py-3.5 text-[14px] font-semibold text-accent transition hover:border-accent/50 active:scale-[0.98] disabled:opacity-50"
              >
                {props.weather ? 'Load more candidates' : 'Load more'}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// LAYERING LAB
// ---------------------------------------------------------------------------
