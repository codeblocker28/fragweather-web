import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bar, Monogram, ScoreRing, SectionTitle, TestSprayButton, WearFeedbackPills, fmt, trackGlow, cap, sign, IconX, IconStar } from './ui';
import { useDebounced } from '../lib/hooks';
import { getConcentrationFamily, getPerfumeById, searchCatalogue, type SearchHit, type WebPerfume } from '../lib/catalogue';
import type { WardrobeRecord } from '../lib/dexieDb';
import { analyzeLayering, layeringScentFromPerfume, scentDisplayName, type LayeringPerfume, type LayeringResult, type LayeringScent } from '../lib/layering';
import { ATTAR_CONCENTRATIONS, SPRAY_CONCENTRATIONS, buildFamilyVariants, concentrationLabel, isAttarProduct, type FamilyVariant } from '../lib/concentrations';
import type { Weather } from '../api/weather';
import type { CommunityCalibration } from '../lib/communityCalibration';
import type { WearFeedbackRecord } from '../lib/wearFeedback';
import { atomizer, paletteForAccords } from '../lib/atomizer';
import { parseWeighted } from '../lib/scoring';
import { latestPairRating, pairBias, togglePairFeedback } from '../lib/wearFeedback';

export function layeringPerfumeOf(p: WebPerfume): LayeringPerfume {
  return {
    id: p.id,
    name: p.name, brand: p.brand, accords: p.accords,
    notesTop: p.notesTop, notesMiddle: p.notesMiddle, notesBase: p.notesBase,
    longevity: p.longevity, sillage: p.sillage,
    winter: p.winter, spring: p.spring, summer: p.summer, autumn: p.autumn, people: p.people,
  };
}

export async function buildScentFromRecord(record: WardrobeRecord, cache: Record<number, WebPerfume>): Promise<LayeringScent | null> {
  const format = record.format === 'ATTAR' ? 'ATTAR' : 'SPRAY';
  if (record.perfumeId > 0) {
    const p = cache[record.perfumeId] ?? (await getPerfumeById(record.perfumeId).catch(() => null));
    if (!p) return null;
    return layeringScentFromPerfume(layeringPerfumeOf(p), format, record.concentration);
  }
  return layeringScentFromPerfume(
    {
      name: record.name, brand: record.brand,
      accords: parseWeighted(record.customAccords),
      notesTop: [], notesMiddle: [], notesBase: [],
      longevity: 0, sillage: 0,
    },
    format,
    record.concentration,
  );
}

export function LabSlot(props: {
  label: string;
  scent: LayeringScent | null;
  wardrobe: WardrobeRecord[];
  cache: Record<number, WebPerfume>;
  ready: boolean;
  calibration: CommunityCalibration | null;
  onPick: (s: LayeringScent) => void;
  onClear: () => void;
  onChange: (s: LayeringScent) => void;
}) {
  const [mode, setMode] = useState<'wardrobe' | 'catalogue'>('wardrobe');
  const [query, setQuery] = useState('');
  const debounced = useDebounced(query, 150);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [variants, setVariants] = useState<FamilyVariant[]>([]);
  const scentPerfumeId = props.scent?.perfume.id;

  useEffect(() => {
    setVariants([]);
    if (!scentPerfumeId) return;
    let cancelled = false;
    void getConcentrationFamily(scentPerfumeId)
      .then((rows) => {
        if (!cancelled) setVariants(buildFamilyVariants(rows, scentPerfumeId));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [scentPerfumeId]);

  useEffect(() => {
    if (!props.ready || mode !== 'catalogue' || debounced.trim() === '') {
      setHits([]);
      return;
    }
    let cancelled = false;
    void searchCatalogue(debounced.trim(), 20)
      .then((r) => {
        if (!cancelled) setHits(r);
      })
      .catch(() => {
        if (!cancelled) setHits([]);
      });
    return () => {
      cancelled = true;
    };
  }, [debounced, mode, props.ready]);

  const pickRecord = async (record: WardrobeRecord) => {
    setBusy(true);
    const s = await buildScentFromRecord(record, props.cache);
    setBusy(false);
    if (s) props.onPick(s);
  };

  const pickHit = async (hit: SearchHit) => {
    setBusy(true);
    const p = await getPerfumeById(hit.id).catch(() => null);
    setBusy(false);
    if (p) props.onPick(layeringScentFromPerfume(layeringPerfumeOf(p)));
  };

  const applyVariant = async (v: FamilyVariant) => {
    if (!props.scent) return;
    if (v.id === props.scent.perfume.id) {
      props.onChange({
        ...props.scent,
        format: v.isAttar ? 'ATTAR' : 'SPRAY',
        concentration: v.label,
      });
      return;
    }
    const p = await getPerfumeById(v.id).catch(() => null);
    if (p) {
      props.onChange(layeringScentFromPerfume(layeringPerfumeOf(p), v.isAttar ? 'ATTAR' : 'SPRAY', v.label));
    }
  };

  if (props.scent) {
    const s = props.scent;
    const badge = props.calibration?.badgeFor(s.perfume) ?? null;
    return (
      <section className="lift-card glow-card rounded-card border border-line bg-panel p-4" onPointerMove={trackGlow}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-sub">{props.label}</p>
            <h3 className="truncate text-[16px] font-semibold">{scentDisplayName(s)}</h3>
            <p className="truncate text-[12px] text-sub">{s.perfume.brand || '—'}</p>
            {badge && (
              <span className="mt-1.5 inline-block rounded-full border border-accent/40 bg-accent/10 px-2.5 py-1 text-[11px] font-semibold text-accent">
                {badge}
              </span>
            )}
          </div>
          <button onClick={props.onClear} aria-label="Clear selection" className="rounded-full border border-line bg-overlay p-1.5 text-sub transition hover:text-ink active:scale-[0.98]">
            <IconX />
          </button>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {(['SPRAY', 'ATTAR'] as const).map((f) => (
            <button
              key={f}
              disabled={f === 'ATTAR' && variants.length > 0 && !variants.some((v) => v.isAttar)}
              onClick={() => {
                if (variants.length > 0) {
                  const pool = variants.filter((v) => v.isAttar === (f === 'ATTAR'));
                  const target = pool.find((v) => v.label === s.concentration) ?? pool[0];
                  if (target) void applyVariant(target);
                  return;
                }
                const list = f === 'ATTAR' ? ATTAR_CONCENTRATIONS : SPRAY_CONCENTRATIONS;
                props.onChange({
                  ...s,
                  format: f,
                  concentration: list.includes(s.concentration)
                    ? s.concentration
                    : f === 'ATTAR'
                      ? 'Pure Oil'
                      : 'EDP',
                });
              }}
              className={`rounded-chip border px-3 py-2 text-[12px] font-semibold transition duration-300 ease-studio active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${
                s.format === f ? 'border-accent bg-raised text-accent' : 'border-line bg-panel text-sub'
              }`}
            >
              {f === 'SPRAY' ? 'Spray' : 'Attar / Oil'}
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {variants.length > 0
            ? variants
                .filter((v) => v.isAttar === (s.format === 'ATTAR'))
                .filter((v, i, arr) => arr.findIndex((x) => x.label === v.label) === i)
                .map((v) => (
                  <button
                    key={v.label}
                    onClick={() => void applyVariant(v)}
                    aria-pressed={s.concentration === v.label}
                    className={`rounded-full border px-3 py-1 text-[12px] font-semibold transition duration-300 ease-studio active:scale-[0.98] ${
                      s.concentration === v.label
                        ? 'border-accent bg-accent text-canvas'
                        : 'border-line bg-panel text-sub hover:text-ink'
                    }`}
                  >
                    {v.label}
                  </button>
                ))
            : (s.format === 'ATTAR' ? ATTAR_CONCENTRATIONS : SPRAY_CONCENTRATIONS).map((c) => (
                <button
                  key={c}
                  onClick={() => props.onChange({ ...s, concentration: c })}
                  className={`rounded-full border px-3 py-1 text-[12px] font-semibold transition duration-300 ease-studio active:scale-[0.98] ${
                    s.concentration === c ? 'border-accent bg-accent text-canvas' : 'border-line bg-panel text-sub'
                  }`}
                >
                  {c}
                </button>
              ))}
        </div>
      </section>
    );
  }

  return (
    <section className="lift-card glow-card rounded-card border border-line bg-panel p-4" onPointerMove={trackGlow}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-sub">{props.label} · pick a scent</p>
        <div className="flex rounded-full border border-line bg-overlay p-0.5 text-[11px] font-semibold">
          {(['wardrobe', 'catalogue'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              aria-pressed={mode === m}
              className={`rounded-full px-2.5 py-1 capitalize transition ${mode === m ? 'bg-panel text-accent shadow-sm' : 'text-sub'}`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>
      {busy && <p className="py-3 text-center text-[12px] text-sub">Loading…</p>}
      {mode === 'wardrobe' && !busy && (
        <div className="mt-3 space-y-1.5">
          {props.wardrobe.length === 0 && (
            <p className="py-2 text-[13px] text-sub">Your wardrobe is empty. Switch to Catalogue search.</p>
          )}
          {props.wardrobe.map((r) => (
            <button
              key={r.id ?? `${r.perfumeId}-${r.name}`}
              onClick={() => void pickRecord(r)}
              className="flex w-full items-center gap-2.5 rounded-chip border border-line bg-raised px-3 py-2.5 text-left transition hover:border-accent/40 active:scale-[0.98]"
            >
              <Monogram text={r.brand || r.name} size={34} />
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-semibold">{r.name}</span>
                <span className="block truncate text-[11px] text-sub">
                  {r.brand || 'Custom'} · {r.format === 'ATTAR' ? 'Attar/Oil' : 'Spray'} · {r.concentration}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
      {mode === 'catalogue' && (
        <div className="mt-3">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search 140,228 scents offline…"
            aria-label="Search catalogue for lab slot"
            className="w-full rounded-full border border-line bg-raised px-4 py-2.5 text-[14px] text-ink outline-none placeholder:text-sub/70 focus:border-accent"
          />
          <div className="mt-2 space-y-1.5">
            {hits.map((h) => (
              <button
                key={h.id}
                onClick={() => void pickHit(h)}
                className="flex w-full items-center gap-2.5 rounded-chip border border-line bg-raised px-3 py-2.5 text-left transition hover:border-accent/40 active:scale-[0.98]"
              >
                <Monogram text={h.brand} size={34} />
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-semibold">{h.name}</span>
                  <span className="tnum block truncate text-[11px] text-sub">
                    {h.brand} · ★ {h.rating.toFixed(2)} · {fmt(h.voteCount)} votes
                  </span>
                </span>
              </button>
            ))}
            {debounced.trim() !== '' && hits.length === 0 && !busy && (
              <p className="py-2 text-center text-[12px] text-sub">No matches.</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export function LabTab(props: {
  ready: boolean;
  weather: Weather | null;
  wardrobe: WardrobeRecord[];
  perfumeCache: Record<number, WebPerfume>;
  calibration: CommunityCalibration | null;
  wearFeedback: WearFeedbackRecord[];
  onWearFeedbackChange: () => Promise<void>;
  notify: (msg: string) => void;
}) {
  const [base, setBase] = useState<LayeringScent | null>(null);
  const [topper, setTopper] = useState<LayeringScent | null>(null);
  const [result, setResult] = useState<LayeringResult | null>(null);
  const preselected = useRef(false);
  const resultRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (preselected.current || props.wardrobe.length < 2) return;
    preselected.current = true;
    void (async () => {
      const b = await buildScentFromRecord(props.wardrobe[0], props.perfumeCache);
      const t = await buildScentFromRecord(props.wardrobe[1], props.perfumeCache);
      if (b) setBase(b);
      if (t) setTopper(t);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.wardrobe.length]);

  const fireDualPlume = useCallback((b: LayeringScent, t: LayeringScent) => {
    requestAnimationFrame(() => {
      const rect = resultRef.current?.getBoundingClientRect();
      const cx = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
      const cy = rect ? rect.top + 24 : window.innerHeight * 0.5;
      atomizer.spray({
        x: cx - 90, y: cy, angle: -Math.PI / 2 + 0.62, spread: 0.32, count: 85,
        colors: paletteForAccords(b.perfume.accords.map((a) => a.name)),
      });
      atomizer.spray({
        x: cx + 90, y: cy, angle: -Math.PI / 2 - 0.62, spread: 0.32, count: 85,
        colors: paletteForAccords(t.perfume.accords.map((a) => a.name)),
      });
      window.setTimeout(() => {
        atomizer.spray({
          x: cx, y: cy - 26, angle: -Math.PI / 2, spread: 0.5, count: 55,
          colors: [...paletteForAccords(b.perfume.accords.map((a) => a.name)), ...paletteForAccords(t.perfume.accords.map((a) => a.name))],
        });
      }, 180);
    });
  }, []);

  const analyze = (b: LayeringScent, t: LayeringScent) => {
    const bias = props.weather
      ? pairBias(
          props.wearFeedback,
          { name: b.perfume.name, brand: b.perfume.brand, accords: b.perfume.accords },
          { name: t.perfume.name, brand: t.perfume.brand, accords: t.perfume.accords },
          props.weather.apparentTemperatureC,
          props.weather.humidityPercent,
        )
      : 0;
    setResult(analyzeLayering(b, t, props.weather, props.calibration, bias));
    fireDualPlume(b, t);
  };

  return (
    <div>
      <p className="tnum text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">Weather-tuned Layering Lab</p>
      <h1 className="mt-1.5 text-[30px] font-semibold tracking-tight">Layering Lab</h1>
      <p className="mt-1 max-w-[680px] text-[14px] leading-relaxed text-sub">
        Pair a base with a topper. Deterministic blends tuned by live weather and community calibration.
      </p>

      <div className="mt-5 grid gap-3 lg:grid-cols-2">
        <LabSlot label="Base · worn first" scent={base} wardrobe={props.wardrobe} cache={props.perfumeCache} ready={props.ready} calibration={props.calibration} onPick={setBase} onClear={() => setBase(null)} onChange={setBase} />
        <LabSlot label="Topper · layered on top" scent={topper} wardrobe={props.wardrobe} cache={props.perfumeCache} ready={props.ready} calibration={props.calibration} onPick={setTopper} onClear={() => setTopper(null)} onChange={setTopper} />
      </div>

      <div className="mt-3 flex justify-center">
        <button
          disabled={!base || !topper}
          onClick={() => {
            if (base && topper) {
              setBase(topper);
              setTopper(base);
              analyze(topper, base);
            }
          }}
          aria-label="Swap base and topper"
          className="flex items-center gap-1.5 rounded-full border border-line bg-panel px-4 py-2 text-[13px] font-semibold text-sub transition hover:text-ink active:scale-[0.98] disabled:opacity-40"
        >
          <span aria-hidden="true">⇅</span> Swap
        </button>
      </div>

      <button
        disabled={!base || !topper}
        onClick={() => base && topper && analyze(base, topper)}
        className="mt-4 w-full rounded-full bg-accent py-3.5 text-[15px] font-semibold text-canvas transition duration-300 ease-studio active:scale-[0.98] disabled:opacity-40"
      >
        Blend Combo
      </button>

      {result && (
        <section ref={resultRef} className="rise-in mt-4 rounded-outer border border-line bg-panel p-5 shadow-[var(--shadow)] sm:p-6">
          <div className="flex items-center gap-4">
            <ScoreRing value={result.compatibilityScore} size={116} />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">Compatibility</p>
              <h3 className="mt-1 text-[24px] font-semibold leading-tight tracking-tight">{result.verdict}</h3>
              <p className="tnum mt-1 text-[13px] font-medium text-ink/75">
                Today’s Air Fit · {result.weatherFitScore}
                {result.weatherDescription ? ` · ${result.weatherDescription}` : ''}
              </p>
              {result.weatherNote && (
                <p className="mt-1 text-[12px] leading-snug text-accent">{result.weatherNote}</p>
              )}
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {result.communityBadge && (
                  <span className="rounded-full bg-accent px-2.5 py-1 text-[11px] font-semibold text-canvas">
                    {result.communityBadge}
                  </span>
                )}
                {result.personalBias !== 0 && (
                  <span className="tnum rounded-full border border-line bg-overlay px-2.5 py-1 text-[11px] font-semibold text-sub">
                    Your bias {sign(result.personalBias)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {result.communityInsight && (
            <p className="mt-4 rounded-card border border-line bg-raised px-4 py-3 text-[13px] leading-relaxed text-ink/85">
              {result.communityInsight}
            </p>
          )}

          <SectionTitle>Application order</SectionTitle>
          <p className="mt-2 rounded-card border border-line bg-raised px-4 py-3 text-[13.5px] leading-relaxed text-ink/85">
            {result.suggestedApplication}
          </p>

          <SectionTitle>Expected scent profile</SectionTitle>
          <ul className="mt-2 space-y-1.5">
            {result.expectedProfile.map((line) => (
              <li key={line} className="flex gap-2 text-[13.5px] leading-snug text-ink/80">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                {line}
              </li>
            ))}
          </ul>

          {result.combinedAccords.length > 0 && (
            <>
              <SectionTitle>Blended accords</SectionTitle>
              <div className="mt-2 space-y-2.5 rounded-card border border-line bg-raised p-4">
                {result.combinedAccords.map((a) => (
                  <Bar key={a.name} label={cap(a.name)} value={a.score} />
                ))}
              </div>
            </>
          )}

          {result.warnings.length > 0 && (
            <>
              <SectionTitle>Watch outs</SectionTitle>
              <ul className="mt-2 space-y-1.5">
                {result.warnings.map((w) => (
                  <li key={w} className="flex gap-2 text-[13px] leading-snug text-red-400">
                    <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-red-400" />
                    {w}
                  </li>
                ))}
              </ul>
            </>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <WearFeedbackPills
              key={`${result.base.perfume.name}|${result.top.perfume.name}`}
              selected={latestPairRating(
                props.wearFeedback,
                { name: result.base.perfume.name, brand: result.base.perfume.brand, accords: result.base.perfume.accords },
                { name: result.top.perfume.name, brand: result.top.perfume.brand, accords: result.top.perfume.accords },
              )}
              onFeedback={(rating) => {
                void (async () => {
                  const action = await togglePairFeedback(
                    { name: result.base.perfume.name, brand: result.base.perfume.brand, accords: result.base.perfume.accords },
                    { name: result.top.perfume.name, brand: result.top.perfume.brand, accords: result.top.perfume.accords },
                    rating,
                    props.weather,
                  );
                  await props.onWearFeedbackChange();
                  props.notify(
                    action === 'removed'
                      ? 'Pair feedback cleared.'
                      : rating > 0
                        ? 'Pair logged. Similar weather gets a boost.'
                        : 'Pair logged. Similar weather gets tempered.',
                  );
                })();
              }}
            />
            <button
              onClick={() => analyze(result.top, result.base)}
              className="ml-auto shrink-0 rounded-full border border-line bg-overlay px-3.5 py-2 text-[12px] font-semibold transition hover:border-accent/50 active:scale-[0.98]"
            >
              Swap order
            </button>
            <TestSprayButton accordNames={result.combinedAccords.map((a) => a.name)} label="Blend again" />
          </div>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// ABOUT (privacy, backup, credits)
// ---------------------------------------------------------------------------
