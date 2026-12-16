import { useEffect, useMemo, useState } from 'react';

export type DetailState =
  | { kind: 'catalogue'; id: number }
  | { kind: 'custom'; record: WardrobeRecord }
  | null;

import { Bar, Chip, IconCheck, IconPlus, IconStar, IconX, ScoreRing, SectionTitle, Sheet, TestSprayButton, WearEvolutionCard, WearFeedbackPills, cap, feedbackLikeOf, fmt, sign, trackGlow } from './ui';
import { getConcentrationFamily, getPerfumeById, type WebPerfume } from '../lib/catalogue';
import { addToWardrobe, removeFromWardrobe, type WardrobeInput } from '../lib/wardrobe';
import type { WardrobeRecord } from '../lib/dexieDb';
import { parseWeighted, recommendedNotes, score, type ScoreBreakdown } from '../lib/scoring';
import { OCCASIONS, occasionFit, blendedTotal, formatDelta, occasionSubtitle, subLabelForCard, type OccasionFitResult, type OccasionId } from '../lib/occasion';
import { simulateWearEvolution, type WearEvolutionInput } from '../lib/wearEvolution';
import { buildFamilyVariants, concentrationLabel, isAttarProduct, type FamilyVariant } from '../lib/concentrations';
import type { CommunityCalibration } from '../lib/communityCalibration';
import { bottleBias, latestPairRating, pairBias, togglePairFeedback, type WearFeedbackRecord } from '../lib/wearFeedback';
import { computeSuitability } from '../lib/detailScoring';
import type { Weather } from '../api/weather';

export function BreakdownBlock({
  breakdown,
  weather,
  displayTotal,
  occasion,
  occasionFitResult,
  onOccasionChange,
}: {
  breakdown: ScoreBreakdown;
  weather: Weather | null;
  displayTotal?: number | null;
  occasion?: OccasionId;
  occasionFitResult?: OccasionFitResult | null;
  onOccasionChange?: (o: OccasionId) => void;
}) {
  return (
    <section className="mt-4 rounded-card border border-line bg-panel p-5">
      <div className="flex items-center gap-4">
        <ScoreRing value={displayTotal ?? breakdown.total} size={116} />
        <div className="min-w-0 flex-1">
          <h3 className="text-[16px] font-semibold">Today’s suitability</h3>
          <p className="tnum text-[12px] text-sub">
            {weather
              ? `${Math.round(weather.apparentTemperatureC)}°C RealFeel · ${weather.humidityPercent}% humidity · ${Math.round(weather.windSpeedKmh)} km/h wind`
              : 'Weather unavailable'}
          </p>
          {occasion && (
            <p className="mt-1 text-[12px] font-medium text-accent">
              {occasion === 'ALL'
                ? 'Balanced across occasions'
                : occasionSubtitle(
                    OCCASIONS.find((o) => o.id === occasion)?.label ?? occasion,
                    (displayTotal ?? breakdown.total) - breakdown.total,
                    occasionFitResult?.reason ?? '',
                  )}
            </p>
          )}
          <div className="mt-3 space-y-2.5">
            <Bar label="Seasonal votes (40%)" value={breakdown.seasonal} />
            <Bar label="Accord physics (35%)" value={breakdown.accordPhysics} />
            <Bar label="Humidity / wind (25%)" value={breakdown.projection} />
          </div>
        </div>
      </div>
      {occasion && onOccasionChange && (
        <div className="mt-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-sub">Occasion</p>
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Occasion for this fragrance">
            {OCCASIONS.map((o) => (
              <button
                key={o.id}
                onClick={() => onOccasionChange(o.id)}
                aria-pressed={occasion === o.id}
                className={`touch-manipulation rounded-full border px-3 py-1.5 text-[12px] font-semibold transition duration-300 ease-studio active:scale-[0.98] ${
                  occasion === o.id
                    ? 'border-accent bg-accent text-canvas'
                    : 'border-line bg-panel text-sub hover:text-ink'
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>

        </div>
      )}
      <ul className="mt-4 space-y-1.5">
        {breakdown.notes.map((n) => (
          <li key={n} className="flex gap-2 text-[13px] leading-snug text-ink/75">
            <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
            {n}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function DetailSheet(props: {
  detail: NonNullable<DetailState>;
  weather: Weather | null;
  wardrobe: WardrobeRecord[];
  calibration: CommunityCalibration | null;
  wearFeedback: WearFeedbackRecord[];
  occasion: OccasionId;
  onOccasionChange: (o: OccasionId) => void;
  onClose: () => void;
  onWardrobeChanged: () => Promise<void>;
  notify: (msg: string) => void;
}) {
  const { detail, weather, wardrobe, calibration, wearFeedback, occasion, onOccasionChange } = props;
  const [perfume, setPerfume] = useState<WebPerfume | null>(null);
  const [loading, setLoading] = useState(detail.kind === 'catalogue');
  const [currentId, setCurrentId] = useState(detail.kind === 'catalogue' ? detail.id : 0);
  const [variants, setVariants] = useState<FamilyVariant[]>([]);
  const [format, setFormat] = useState<'SPRAY' | 'ATTAR'>('SPRAY');
  const [showEvolution, setShowEvolution] = useState(false);
  const [concentration, setConcentration] = useState('EDP');

  useEffect(() => {
    if (detail.kind !== 'catalogue') return;
    let cancelled = false;
    setLoading(true);
    setPerfume(null);
    void getPerfumeById(currentId)
      .then((p) => {
        if (!cancelled) setPerfume(p);
      })
      .catch(() => {
        if (!cancelled) setPerfume(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [detail, currentId]);

  // Real concentration family (sibling rows) for the current variant.
  useEffect(() => {
    if (detail.kind !== 'catalogue') return;
    let cancelled = false;
    void getConcentrationFamily(currentId)
      .then((rows) => {
        if (!cancelled) setVariants(buildFamilyVariants(rows, currentId));
      })
      .catch(() => {
        if (!cancelled) setVariants([]);
      });
    return () => {
      cancelled = true;
    };
  }, [detail, currentId]);

  // Format + concentration follow the loaded variant (Android parity).
  useEffect(() => {
    if (!perfume) return;
    const variant = variants.find((v) => v.id === perfume.id);
    if (variant) {
      setFormat(variant.isAttar ? 'ATTAR' : 'SPRAY');
      setConcentration(variant.label);
    } else {
      setFormat(perfume.attarCtx ? 'ATTAR' : 'SPRAY');
    }
  }, [perfume, variants]);

  const savedHere =
    detail.kind === 'catalogue'
      ? wardrobe.find((r) => r.perfumeId === currentId && r.format === format && r.concentration === concentration)
      : undefined;

  const saveWardrobeVariant = async () => {
    if (detail.kind !== 'catalogue' || !perfume) return;
    // Android repoint semantics: saving a sibling concentration replaces the
    // existing family entry instead of duplicating the bottle.
    const familyIds = new Set(variants.map((v) => v.id));
    for (const r of wardrobe) {
      if (familyIds.has(r.perfumeId) && r.id) await removeFromWardrobe(r.id);
    }
    const input: WardrobeInput = {
      perfumeId: perfume.id,
      name: perfume.name,
      brand: perfume.brand,
      format,
      concentration,
      sizeMl: null,
      customAccords: '',
      primarySeason: 'ALL_SEASON',
      addedAt: Date.now(),
    };
    await addToWardrobe(input);
    await props.onWardrobeChanged();
    props.notify('Added to your wardrobe');
  };

  const removeSavedVariant = async () => {
    if (!savedHere?.id) return;
    await removeFromWardrobe(savedHere.id);
    await props.onWardrobeChanged();
    props.notify('Removed from wardrobe');
  };

  const switchFormat = (target: 'SPRAY' | 'ATTAR') => {
    setFormat(target);
    const pool = variants.filter((v) => v.isAttar === (target === 'ATTAR'));
    const switchTo = pool.find((v) => v.label === concentration) ?? pool[0];
    if (switchTo && switchTo.id !== currentId) setCurrentId(switchTo.id);
  };

  // Single unified pipeline for catalogue + custom branches: base score
  // (weather + calibration + wear bias) -> occasion delta -> adjusted ring.
  const suitability =
    weather && (detail.kind === 'custom' || perfume)
      ? computeSuitability({
          record:
            detail.kind === 'custom'
              ? detail.record
              : ({ perfumeId: perfume!.id, name: perfume!.name, brand: perfume!.brand } as WardrobeRecord),
          perfume: detail.kind === 'custom' ? null : perfume,
          weather,
          occasion,
          isAttar: detail.kind === 'custom' ? detail.record.format === 'ATTAR' : format === 'ATTAR',
          calibration,
          personalBias: bottleBias(
            wearFeedback,
            feedbackLikeOf(
              detail.kind === 'custom'
                ? detail.record
                : ({ perfumeId: perfume!.id, name: perfume!.name, brand: perfume!.brand } as WardrobeRecord),
              detail.kind === 'custom' ? null : perfume,
            ),
            weather.apparentTemperatureC,
            weather.humidityPercent,
          ),
        })
      : null;
  const breakdown = suitability?.breakdown ?? null;
  const detailFit = suitability?.occasionFit ?? null;
  const detailDisplayTotal = suitability?.occasionAdjustedScore ?? null;
  const title = detail.kind === 'custom' ? detail.record.name : (perfume?.name ?? 'Fragrance');
  const badge = perfume ? (calibration?.badgeFor(perfume) ?? null) : null;
  const dayNightTotal = perfume ? perfume.day + perfume.night : 0;
  const dayNightLabel =
    perfume && dayNightTotal > 0
      ? `${Math.round((perfume.day / dayNightTotal) * 100)}% Day · ${100 - Math.round((perfume.day / dayNightTotal) * 100)}% Night`
      : 'Day/Night unrated';

  return (
    <Sheet title={title} onClose={props.onClose}>
      {loading && (
        <div className="flex flex-col items-center gap-3 py-10">
          <div className="h-9 w-9 animate-spin rounded-full border-[3px] border-overlay border-t-accent" />
          <p className="text-[13px] text-sub">Loading fragrance…</p>
        </div>
      )}

      {detail.kind === 'custom' && (
        <div>
          <p className="text-[13px] text-sub">
            {detail.record.brand || 'Custom scent'} · {detail.record.format === 'ATTAR' ? 'Attar / Oil' : 'Spray'} ·{' '}
            {detail.record.concentration}
          </p>
          <div className="mt-3" onClick={() => setShowEvolution((v) => !v)}>
            <TestSprayButton accordNames={parseWeighted(detail.record.customAccords).map((a) => a.name)} />
          </div>
          {showEvolution && weather && (
            <WearEvolutionCard
              input={{
                accords: parseWeighted(detail.record.customAccords),
                longevity: 0,
                sillage: 0,
                day: 0,
                night: 0,
                attarCtx: detail.record.format === 'ATTAR',
              }}
              weather={weather}
              format={detail.record.format as 'SPRAY' | 'ATTAR'}
              concentration={detail.record.concentration}
            />
          )}
          {breakdown && (
            <BreakdownBlock
              breakdown={breakdown}
              weather={weather}
              displayTotal={detailDisplayTotal}
              occasion={occasion}
              occasionFitResult={detailFit}
              onOccasionChange={onOccasionChange}
            />
          )}
          {detailFit && (
            <p className="mt-3 rounded-card border border-line bg-raised px-4 py-3 text-[13px] leading-relaxed text-ink/85">
              <span className="font-semibold text-accent">{detailFit.reason}</span> {detailFit.tip}
            </p>
          )}
          <SectionTitle>Main accords</SectionTitle>
          <div className="mt-2 space-y-2.5 rounded-card border border-line bg-panel p-4">
            {parseWeighted(detail.record.customAccords).map((a) => (
              <Bar key={a.name} label={cap(a.name)} value={a.score} />
            ))}
            {detail.record.customAccords.trim() === '' && (
              <p className="text-[13px] text-sub">No accords declared. Scored as aromatic.</p>
            )}
          </div>
          <button
            onClick={async () => {
              if (detail.record.id) await removeFromWardrobe(detail.record.id);
              await props.onWardrobeChanged();
              props.notify('Removed from wardrobe');
              props.onClose();
            }}
            className="mt-6 w-full rounded-full border border-red-400/40 bg-panel py-3 text-[14px] font-semibold text-red-400 transition hover:bg-red-400/10 active:scale-[0.98]"
          >
            Remove from wardrobe
          </button>
        </div>
      )}

      {!loading && detail.kind === 'catalogue' && perfume && (
        <div>
          <div className="rounded-outer border border-line bg-raised p-5">
            <div className="flex items-center gap-2">
              <p className="tnum text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">{perfume.brand}</p>
              <span className="tnum rounded-full border border-line bg-panel px-2 py-0.5 text-[10px] font-semibold text-sub">
                {concentration}
              </span>
            </div>
            <h3 className="mt-1 text-[26px] font-semibold leading-tight tracking-tight">{perfume.name}</h3>
            <p className="tnum mt-1.5 flex flex-wrap items-center gap-x-1.5 text-[13px] text-sub">
              <IconStar /> {perfume.rating.toFixed(2)} <span>·</span> {fmt(perfume.voteCount)} votes
              {perfume.year ? <span>· {perfume.year}</span> : null}
              <span>· {cap(perfume.gender)}</span>
            </p>
            {perfume.perfumer.length > 0 && (
              <p className="mt-0.5 text-[12px] text-sub">Perfumer: {perfume.perfumer.join(', ')}</p>
            )}
            {badge && (
              <span className="mt-2.5 inline-block rounded-full bg-accent px-2.5 py-1 text-[11px] font-semibold text-canvas">
                {badge}
              </span>
            )}
            <div className="tnum mt-3 flex flex-wrap gap-1.5">
              <Chip>Longevity {perfume.longevity.toFixed(1)}/5</Chip>
              <Chip>Sillage {perfume.sillage.toFixed(1)}/5</Chip>
              <Chip>{dayNightLabel}</Chip>
            </div>
            <div className="mt-4" onClick={() => setShowEvolution((v) => !v)}>
              <TestSprayButton accordNames={perfume.accords.map((a) => a.name)} />
            </div>
            {showEvolution && weather && (
              <WearEvolutionCard
                input={{
                  accords: perfume.accords,
                  notesTop: perfume.notesTop,
                  notesBase: perfume.notesBase,
                  longevity: perfume.longevity,
                  sillage: perfume.sillage,
                  day: perfume.day,
                  night: perfume.night,
                  attarCtx: perfume.attarCtx,
                }}
                weather={weather}
                format={format}
                concentration={concentration}
              />
            )}
          </div>

          {breakdown && (
            <BreakdownBlock
              breakdown={breakdown}
              weather={weather}
              displayTotal={detailDisplayTotal}
              occasion={occasion}
              occasionFitResult={detailFit}
              onOccasionChange={onOccasionChange}
            />
          )}
          {detailFit && (
            <p className="mt-3 rounded-card border border-line bg-raised px-4 py-3 text-[13px] leading-relaxed text-ink/85">
              <span className="font-semibold text-accent">{detailFit.reason}</span> {detailFit.tip}
            </p>
          )}

          <SectionTitle>Add to my wardrobe</SectionTitle>
          <div className="mt-2 rounded-card border border-line bg-panel p-4">
            <p className="text-[13px] text-sub">Format & concentration affect occasion fit.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {(['SPRAY', 'ATTAR'] as const).map((f) => {
                const attarAllowed = variants.some((v) => v.isAttar);
                const disabled = f === 'ATTAR' && !attarAllowed;
                return (
                  <button
                    key={f}
                    disabled={disabled}
                    onClick={() => switchFormat(f)}
                    className={`rounded-chip border px-3 py-2.5 text-[13px] font-semibold transition duration-300 ease-studio active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${
                      format === f
                        ? 'border-accent bg-raised text-accent'
                        : 'border-line bg-panel text-sub hover:text-ink'
                    }`}
                  >
                    {f === 'SPRAY' ? 'Spray' : 'Attar / Oil'}
                  </button>
                );
              })}
            </div>
            <p className="mt-4 text-[12px] font-semibold text-sub">Concentration</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {variants
                .filter((v) => v.isAttar === (format === 'ATTAR'))
                .filter((v, i, arr) => arr.findIndex((x) => x.label === v.label) === i)
                .map((v) => (
                  <button
                    key={v.label}
                    onClick={() => {
                      if (v.id !== currentId) setCurrentId(v.id);
                    }}
                    aria-pressed={concentration === v.label}
                    className={`rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition duration-300 ease-studio active:scale-[0.98] ${
                      concentration === v.label
                        ? 'border-accent bg-accent text-canvas'
                        : 'border-line bg-panel text-sub hover:text-ink'
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              {variants.length === 0 && (
                <button
                  disabled
                  className="rounded-full border border-accent bg-accent px-3.5 py-1.5 text-[13px] font-semibold text-canvas"
                >
                  {concentration}
                </button>
              )}
            </div>
            {savedHere ? (
              <>
                <button
                  onClick={() => props.notify('Already in your wardrobe')}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-full border border-accent/40 bg-accent/10 py-3 text-[14px] font-semibold text-accent transition duration-300 ease-studio active:scale-[0.98]"
                >
                  ✓ Saved in Wardrobe
                </button>
                <button
                  onClick={() => void removeSavedVariant()}
                  className="mt-2 w-full py-1 text-[13px] font-medium text-red-400 transition hover:underline"
                >
                  Remove from wardrobe
                </button>
              </>
            ) : (
              <button
                onClick={() => void saveWardrobeVariant()}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-accent py-3 text-[14px] font-semibold text-canvas transition duration-300 ease-studio hover:opacity-90 active:scale-[0.98]"
              >
                + Add to wardrobe
              </button>
            )}
          </div>

          <SectionTitle>Main accords</SectionTitle>
          <div className="mt-2 space-y-2.5 rounded-card border border-line bg-panel p-4">
            {perfume.accords.map((a) => (
              <Bar key={a.name} label={cap(a.name)} value={a.score} />
            ))}
          </div>

          <SectionTitle>Notes</SectionTitle>
          <div className="mt-2 space-y-3 rounded-card border border-line bg-panel p-4">
            {(
              [
                ['Top', perfume.notesTop],
                ['Middle', perfume.notesMiddle],
                ['Base', perfume.notesBase],
              ] as const
            ).map(([label, list]) => (
              <div key={label}>
                <p className="text-[12px] font-semibold text-sub">{label}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {list.length > 0 ? list.map((n) => <Chip key={n}>{n}</Chip>) : <span className="text-[12px] text-sub">—</span>}
                </div>
              </div>
            ))}
          </div>

          <SectionTitle>Community seasons</SectionTitle>
          <div className="mt-2 space-y-2.5 rounded-card border border-line bg-panel p-4">
            {(
              [
                ['Winter', perfume.communitySeasons.winter],
                ['Spring', perfume.communitySeasons.spring],
                ['Summer', perfume.communitySeasons.summer],
                ['Autumn', perfume.communitySeasons.autumn],
              ] as const
            ).map(([label, votes]) => {
              const max = Math.max(
                perfume.communitySeasons.winter,
                perfume.communitySeasons.spring,
                perfume.communitySeasons.summer,
                perfume.communitySeasons.autumn,
                1,
              );
              return <Bar key={label} label={label} value={votes} max={max} suffix={fmt(votes)} />;
            })}
          </div>
        </div>
      )}

      {!loading && detail.kind === 'catalogue' && !perfume && (
        <p className="py-8 text-center text-[14px] text-sub">Fragrance not found in the offline catalogue.</p>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// CUSTOM SCENT SHEET
// ---------------------------------------------------------------------------
