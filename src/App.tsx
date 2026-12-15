import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  MOOD_FILTERS,
  encodeCustomAccords,
  moodMatches,
  parseWeighted,
  recommendedNotes,
  score,
  scoreWardrobe,
  seasonFor,
  type MoodFilterId,
  type ScoreBreakdown,
} from './lib/scoring';
import {
  getPerfumeById,
  getPopularPage,
  initCatalogue,
  searchCatalogue,
  type SearchHit,
  type WebPerfume,
} from './lib/catalogue';
import {
  addToWardrobe,
  clearWardrobe,
  downloadWardrobeBackup,
  getWardrobe,
  importWardrobeJSON,
  removeFromWardrobe,
  type WardrobeInput,
} from './lib/wardrobe';
import type { WardrobeRecord } from './lib/dexieDb';
import {
  fetchWeatherForCoords,
  getCurrentWeather,
  searchCities,
  weatherCodeLabel,
  type CityResult,
  type Weather,
} from './api/weather';
import {
  Bar,
  Chip,
  IconCheck,
  IconDownload,
  IconHome,
  IconLayers,
  IconList,
  IconPin,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconShield,
  IconStar,
  IconTrash,
  IconUpload,
  IconX,
  Monogram,
  ScoreRing,
  fmt,
} from './components/ui';
import {
  loadCommunityCalibration,
  type CommunityCalibration,
} from './lib/communityCalibration';
import {
  analyzeLayering,
  layeringScentFromPerfume,
  scentDisplayName,
  type LayeringPerfume,
  type LayeringResult,
  type LayeringScent,
} from './lib/layering';
import {
  bottleBias,
  getAllWearFeedback,
  pairBias,
  recordBottleFeedback,
  recordPairFeedback,
  resetWearFeedback,
  type FeedbackPerfume,
  type WearFeedbackRecord,
} from './lib/wearFeedback';

type Tab = 'home' | 'search' | 'lab' | 'all';
type DetailState =
  | { kind: 'catalogue'; id: number }
  | { kind: 'custom'; record: WardrobeRecord }
  | null;

interface Scored {
  record: WardrobeRecord;
  perfume: WebPerfume | null;
  breakdown: ScoreBreakdown | null;
  terms: string[];
}

const DHAKA = { latitude: 23.81, longitude: 90.41, label: 'Dhaka' };
const CONCENTRATIONS = ['EDP', 'EDT', 'Parfum', 'Body Mist', 'Attar'];
const CUSTOM_ACCORDS = [
  'citrus', 'fresh', 'aquatic', 'green', 'fruity', 'floral', 'white floral',
  'woody', 'oud', 'amber', 'vanilla', 'musk', 'powdery', 'spicy', 'sweet',
  'leather', 'lavender', 'aromatic',
];
const SEASON_OPTIONS: { id: string; label: string }[] = [
  { id: 'ALL_SEASON', label: 'All year' },
  { id: 'WINTER', label: 'Winter' },
  { id: 'SPRING', label: 'Spring' },
  { id: 'SUMMER', label: 'Summer' },
  { id: 'FALL', label: 'Autumn' },
];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const seasonLabel = () => cap(seasonFor().toLowerCase());

/** Perfume identity for calibration matching + wear-feedback keys. */
function identityOf(record: WardrobeRecord, perfume: WebPerfume | null): { name: string; brand: string } {
  return perfume
    ? { name: perfume.name, brand: perfume.brand }
    : { name: record.name, brand: record.brand };
}

function feedbackLikeOf(record: WardrobeRecord, perfume: WebPerfume | null): FeedbackPerfume {
  return perfume
    ? { name: perfume.name, brand: perfume.brand, accords: perfume.accords }
    : { name: record.name, brand: record.brand, accords: parseWeighted(record.customAccords) };
}

function useDebounced(value: string, ms = 300): string {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Generic bottom sheet shell. */
function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true">
      <button aria-label="Close" className="absolute inset-0 bg-ink/40 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-t-[28px] bg-white shadow-2xl sm:rounded-[28px]">
        <div className="flex items-center justify-between px-5 pb-2 pt-4">
          <h2 className="text-lg font-bold text-ink">{title}</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-full bg-pilltrack p-1.5 text-secondary transition hover:text-ink"
          >
            <IconX />
          </button>
        </div>
        <div className="overflow-y-auto px-5 pb-6">{children}</div>
      </div>
    </div>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="mt-6 text-[11px] font-bold uppercase tracking-[0.14em] text-secondary">{children}</h3>
  );
}

export default function App() {
  const [catalogueReady, setCatalogueReady] = useState(false);
  const [catalogueError, setCatalogueError] = useState<string | null>(null);
  const [rowCount, setRowCount] = useState(140228);

  const [weather, setWeather] = useState<Weather | null>(null);
  const [cityLabel, setCityLabel] = useState('Dhaka');
  const [coords, setCoords] = useState({ latitude: DHAKA.latitude, longitude: DHAKA.longitude });
  const [isGps, setIsGps] = useState(false);
  const [weatherBusy, setWeatherBusy] = useState(false);

  const [wardrobe, setWardrobe] = useState<WardrobeRecord[]>([]);
  const [perfumeCache, setPerfumeCache] = useState<Record<number, WebPerfume>>({});
  const [calibration, setCalibration] = useState<CommunityCalibration | null>(null);
  const [wearFeedback, setWearFeedback] = useState<WearFeedbackRecord[]>([]);

  const reloadWearFeedback = useCallback(async () => {
    try {
      setWearFeedback(await getAllWearFeedback());
    } catch {
      setWearFeedback([]);
    }
  }, []);

  const [tab, setTab] = useState<Tab>('home');
  const [mood, setMood] = useState<MoodFilterId>('ALL');
  const [detail, setDetail] = useState<DetailState>(null);
  const [showCustom, setShowCustom] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [showLocation, setShowLocation] = useState(false);
  const [toast, setToast] = useState<{ msg: string; key: number } | null>(null);

  const showToast = useCallback((msg: string) => setToast({ msg, key: Date.now() }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  const reloadWardrobe = useCallback(async () => {
    setWardrobe(await getWardrobe());
  }, []);

  const savePlace = useCallback((label: string, lat: number, lon: number, gps: boolean) => {
    setCityLabel(label);
    setCoords({ latitude: lat, longitude: lon });
    setIsGps(gps);
    try {
      localStorage.setItem('fw.place.v1', JSON.stringify({ label, lat, lon, gps }));
    } catch {
      /* storage unavailable */
    }
  }, []);

  // --- boot: catalogue worker + wardrobe + initial weather ---
  useEffect(() => {
    initCatalogue()
      .then((info) => {
        setRowCount(info.rowCount);
        setCatalogueReady(true);
      })
      .catch((e) => setCatalogueError(e instanceof Error ? e.message : String(e)));
    void reloadWardrobe();
    void reloadWearFeedback();
    void loadCommunityCalibration()
      .then((c) => setCalibration(c))
      .catch(() => setCalibration(null));

    let saved: { label: string; lat: number; lon: number; gps: boolean } | null = null;
    try {
      const raw = localStorage.getItem('fw.place.v1');
      if (raw) saved = JSON.parse(raw);
    } catch {
      /* ignore */
    }
    if (saved) {
      savePlace(saved.label, saved.lat, saved.lon, saved.gps);
      void fetchWeatherForCoords(saved.lat, saved.lon)
        .then(setWeather)
        .catch(() => undefined);
    } else {
      void fetchWeatherForCoords(DHAKA.latitude, DHAKA.longitude)
        .then(setWeather)
        .catch(() => undefined);
    }
  }, [reloadWardrobe, savePlace]);

  // --- fetch catalogue rows for wardrobe bottles (for scoring) ---
  useEffect(() => {
    if (!catalogueReady) return;
    const missing = [...new Set(wardrobe.map((r) => r.perfumeId).filter((id) => id > 0 && !(id in perfumeCache)))];
    if (missing.length === 0) return;
    let cancelled = false;
    void Promise.all(missing.map((id) => getPerfumeById(id).catch(() => null))).then((results) => {
      if (cancelled) return;
      setPerfumeCache((prev) => {
        const next = { ...prev };
        missing.forEach((id, i) => {
          const p = results[i];
          if (p) next[id] = p;
        });
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wardrobe, catalogueReady]);

  const scored: Scored[] = useMemo(() => {
    const items = wardrobe.map((record) => {
      const perfume = record.perfumeId > 0 ? (perfumeCache[record.perfumeId] ?? null) : null;
      const terms = (perfume ? perfume.accords : parseWeighted(record.customAccords))
        .slice(0, 4)
        .map((a) => a.name.toLowerCase());
      const bias = weather
        ? bottleBias(wearFeedback, feedbackLikeOf(record, perfume), weather.apparentTemperatureC, weather.humidityPercent)
        : 0;
      const breakdown = weather ? scoreWardrobe(record, perfume, weather, new Date(), calibration, bias) : null;
      return { record, perfume, breakdown, terms };
    });
    items.sort((a, b) => {
      const ta = a.breakdown?.total ?? -1;
      const tb = b.breakdown?.total ?? -1;
      if (tb !== ta) return tb - ta;
      return b.record.addedAt - a.record.addedAt;
    });
    return items;
  }, [wardrobe, perfumeCache, weather, calibration, wearFeedback]);

  const filtered = useMemo(
    () =>
      scored.filter((s) =>
        moodMatches(
          mood,
          { accordTerms: s.terms, accordPhysics: s.breakdown?.accordPhysics ?? 0, format: s.record.format },
          weather,
        ),
      ),
    [scored, mood, weather],
  );

  const refreshWeather = useCallback(async () => {
    if (weatherBusy) return;
    setWeatherBusy(true);
    try {
      const w = isGps
        ? await getCurrentWeather({ forceRefresh: true })
        : await fetchWeatherForCoords(coords.latitude, coords.longitude, { forceRefresh: true });
      setWeather(w);
      showToast('Weather updated just now');
    } catch {
      showToast("Couldn't fetch live weather — check your connection");
    } finally {
      setWeatherBusy(false);
    }
  }, [weatherBusy, isGps, coords, showToast]);

  const useMyLocation = useCallback(async () => {
    setWeatherBusy(true);
    try {
      const w = await getCurrentWeather({ forceRefresh: true });
      setWeather(w);
      savePlace('Your location', w.latitude, w.longitude, true);
      setShowLocation(false);
      showToast('Weather updated just now');
    } catch {
      showToast('Location unavailable — try searching a city instead');
    } finally {
      setWeatherBusy(false);
    }
  }, [savePlace, showToast]);

  const pickCity = useCallback(
    async (city: CityResult) => {
      setWeatherBusy(true);
      try {
        const w = await fetchWeatherForCoords(city.latitude, city.longitude, { forceRefresh: true });
        setWeather(w);
        savePlace(city.name, city.latitude, city.longitude, false);
        setShowLocation(false);
        showToast('Weather updated just now');
      } catch {
        showToast("Couldn't fetch weather for that city");
      } finally {
        setWeatherBusy(false);
      }
    },
    [savePlace, showToast],
  );

  const deleteRecord = useCallback(
    async (id: number) => {
      await removeFromWardrobe(id);
      await reloadWardrobe();
      showToast('Removed from wardrobe');
    },
    [reloadWardrobe, showToast],
  );

  const openDetailFor = useCallback(
    (s: Scored) => {
      if (s.record.perfumeId > 0) setDetail({ kind: 'catalogue', id: s.record.perfumeId });
      else setDetail({ kind: 'custom', record: s.record });
    },
    [],
  );

  return (
    <div className="min-h-screen bg-[#E7EBF5] sm:flex sm:items-start sm:justify-center sm:py-6">
      <div className="relative mx-auto flex min-h-screen w-full max-w-md flex-col bg-[#F7F8FC] shadow-[0_0_60px_rgba(59,82,132,0.18)] sm:min-h-[calc(100vh-3rem)] sm:rounded-[28px] sm:border sm:border-ice">
        {/* scrollable content */}
        <div className="flex-1 px-5 pb-44 pt-5">
          {tab === 'home' && (
            <HomeTab
              weather={weather}
              cityLabel={cityLabel}
              mood={mood}
              setMood={setMood}
              featured={filtered[0] ?? null}
              rest={filtered.slice(1)}
              rankedCount={filtered.length}
              wardrobeEmpty={wardrobe.length === 0}
              onOpenDetail={openDetailFor}
              onDelete={deleteRecord}
              onAddCustom={() => setShowCustom(true)}
              onOpenLocation={() => setShowLocation(true)}
              onOpenPrivacy={() => setShowPrivacy(true)}
              onBrowse={() => setTab('search')}
              calibration={calibration}
              onBottleFeedback={async (s, rating) => {
                await recordBottleFeedback(feedbackLikeOf(s.record, s.perfume), rating, weather);
                await reloadWearFeedback();
                showToast(rating > 0 ? 'Noted — your scores will adapt 👍' : 'Noted — we’ll go lighter next time');
              }}
            />
          )}
          {tab === 'search' && (
            <SearchTab
              ready={catalogueReady}
              error={catalogueError}
              rowCount={rowCount}
              weather={weather}
              wardrobe={wardrobe}
              calibration={calibration}
              onOpenPerfume={(id) => setDetail({ kind: 'catalogue', id })}
              onToggleWardrobe={async (hit) => {
                const existing = wardrobe.find((r) => r.perfumeId === hit.id);
                if (existing?.id) await deleteRecord(existing.id);
                else {
                  await addToWardrobe({
                    perfumeId: hit.id, name: hit.name, brand: hit.brand,
                    format: 'SPRAY', concentration: 'EDP', sizeMl: null,
                    customAccords: '', primarySeason: 'ALL_SEASON', addedAt: Date.now(),
                  });
                  await reloadWardrobe();
                  showToast('Added to your wardrobe');
                }
              }}
            />
          )}
          {tab === 'lab' && (
            <LabTab
              ready={catalogueReady}
              weather={weather}
              wardrobe={wardrobe}
              perfumeCache={perfumeCache}
              calibration={calibration}
              wearFeedback={wearFeedback}
              onWearFeedbackChange={reloadWearFeedback}
              notify={showToast}
            />
          )}
          {tab === 'all' && (
            <AllTab
              ready={catalogueReady}
              weather={weather}
              wardrobe={wardrobe}
              calibration={calibration}
              onOpenPerfume={(id) => setDetail({ kind: 'catalogue', id })}
              onToggleWardrobe={async (hit) => {
                const existing = wardrobe.find((r) => r.perfumeId === hit.id);
                if (existing?.id) await deleteRecord(existing.id);
                else {
                  await addToWardrobe({
                    perfumeId: hit.id, name: hit.name, brand: hit.brand,
                    format: 'SPRAY', concentration: 'EDP', sizeMl: null,
                    customAccords: '', primarySeason: 'ALL_SEASON', addedAt: Date.now(),
                  });
                  await reloadWardrobe();
                  showToast('Added to your wardrobe');
                }
              }}
            />
          )}
        </div>

        {/* bottom stack: floating weather pill + nav */}
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 mx-auto w-full max-w-md px-4 pb-3 sm:bottom-6">
          <div className="pointer-events-auto mb-2.5 flex items-center gap-3 rounded-full bg-white/90 py-2 pl-4 pr-2 shadow-[0_10px_30px_rgba(26,34,56,0.16)] ring-1 ring-ice backdrop-blur">
            {weather ? (
              <>
                <span className="text-[15px] font-bold text-ink [font-variant-numeric:tabular-nums]">
                  {Math.round(weather.temperatureC)}° {weatherCodeLabel(weather.weatherCode)}
                </span>
                <span className="truncate text-[12px] text-secondary [font-variant-numeric:tabular-nums]">
                  RealFeel {Math.round(weather.apparentTemperatureC)}° · {weather.humidityPercent}% humidity
                </span>
              </>
            ) : (
              <span className="text-[13px] text-secondary">Fetching weather…</span>
            )}
            <button
              onClick={() => void refreshWeather()}
              disabled={weatherBusy}
              aria-label="Refresh weather"
              className="ml-auto rounded-full bg-ice p-2 text-slateindigo transition hover:bg-pilltrack disabled:opacity-50"
            >
              <IconRefresh spinning={weatherBusy} />
            </button>
          </div>
          <nav className="pointer-events-auto flex items-center justify-around rounded-full bg-white/90 px-2 py-2 shadow-[0_10px_30px_rgba(26,34,56,0.16)] ring-1 ring-ice backdrop-blur">
            <NavButton active={tab === 'home'} onClick={() => setTab('home')} label="Home">
              <IconHome />
            </NavButton>
            <NavButton active={tab === 'search'} onClick={() => setTab('search')} label="Search">
              <IconSearch />
            </NavButton>
            <NavButton active={tab === 'lab'} onClick={() => setTab('lab')} label="Lab">
              <IconLayers />
            </NavButton>
            <NavButton active={tab === 'all'} onClick={() => setTab('all')} label="All">
              <IconList />
            </NavButton>
          </nav>
        </div>

        {/* toast */}
        {toast && (
          <div
            key={toast.key}
            className="fixed inset-x-0 bottom-40 z-50 mx-auto w-fit max-w-[86%] rounded-full bg-ink px-4 py-2.5 text-center text-[13px] font-medium text-white shadow-xl"
          >
            {toast.msg}
          </div>
        )}

        {/* sheets */}
        {detail && (
          <DetailSheet
            detail={detail}
            weather={weather}
            wardrobe={wardrobe}
            calibration={calibration}
            wearFeedback={wearFeedback}
            onClose={() => setDetail(null)}
            onWardrobeChanged={async () => {
              await reloadWardrobe();
            }}
            notify={showToast}
          />
        )}
        {showCustom && (
          <CustomScentSheet
            onClose={() => setShowCustom(false)}
            onSaved={async () => {
              setShowCustom(false);
              await reloadWardrobe();
              showToast('Custom scent saved');
            }}
          />
        )}
        {showPrivacy && (
          <PrivacySheet
            wardrobeCount={wardrobe.length}
            wearCount={wearFeedback.length}
            onClose={() => setShowPrivacy(false)}
            onImported={async (msg) => {
              await reloadWardrobe();
              showToast(msg);
            }}
            onReset={async () => {
              await clearWardrobe();
              await reloadWardrobe();
              showToast('Wardrobe cleared');
            }}
            onResetWear={async () => {
              await resetWearFeedback();
              await reloadWearFeedback();
              showToast('Wear feedback reset');
            }}
          />
        )}
        {showLocation && (
          <LocationSheet
            busy={weatherBusy}
            onClose={() => setShowLocation(false)}
            onUseGps={() => void useMyLocation()}
            onPick={(c) => void pickCity(c)}
          />
        )}
      </div>
    </div>
  );
}

function NavButton({
  active,
  onClick,
  label,
  children,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold transition ${
        active ? 'bg-slateindigo text-white' : 'text-secondary hover:text-ink'
      }`}
    >
      {children}
      {label}
    </button>
  );
}

// ---------------------------------------------------------------------------
// HOME
// ---------------------------------------------------------------------------

function HomeTab(props: {
  weather: Weather | null;
  cityLabel: string;
  mood: MoodFilterId;
  setMood: (m: MoodFilterId) => void;
  featured: Scored | null;
  rest: Scored[];
  rankedCount: number;
  wardrobeEmpty: boolean;
  onOpenDetail: (s: Scored) => void;
  onDelete: (id: number) => void;
  onAddCustom: () => void;
  onOpenLocation: () => void;
  onOpenPrivacy: () => void;
  onBrowse: () => void;
  calibration: CommunityCalibration | null;
  onBottleFeedback: (s: Scored, rating: 1 | -1) => Promise<void>;
}) {
  const { weather } = props;
  const notes = weather ? recommendedNotes(weather) : [];
  return (
    <div>
      {/* top bar */}
      <header className="flex items-start justify-between">
        <div>
          <h1 className="text-[22px] font-bold leading-tight tracking-tight text-ink">FragWeather</h1>
          <p className="text-[13px] text-secondary">
            {props.cityLabel} · {seasonLabel()}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={props.onOpenLocation}
            aria-label="Choose location"
            className="rounded-full bg-white p-2.5 text-slateindigo shadow-sm ring-1 ring-ice transition hover:bg-ice"
          >
            <IconPin />
          </button>
          <button
            onClick={props.onOpenPrivacy}
            aria-label="Privacy and backup"
            className="rounded-full bg-white p-2.5 text-slateindigo shadow-sm ring-1 ring-ice transition hover:bg-ice"
          >
            <IconShield />
          </button>
        </div>
      </header>

      {/* weather summary */}
      <section className="mt-5 rounded-[24px] bg-ice/70 p-5 ring-1 ring-ice">
        {weather ? (
          <div className="flex items-end justify-between gap-4">
            <div>
              <div className="text-[56px] font-light leading-none tracking-[-2px] text-ink [font-variant-numeric:tabular-nums]">
                {Math.round(weather.apparentTemperatureC)}°
              </div>
              <div className="mt-1.5 text-[15px] font-medium text-ink/80">
                {weatherCodeLabel(weather.weatherCode)}
              </div>
              <div className="text-[12px] text-secondary">
                RealFeel {Math.round(weather.apparentTemperatureC)}° · {weather.humidityPercent}% humidity ·{' '}
                {Math.round(weather.windSpeedKmh)} km/h wind
              </div>
            </div>
            {notes.length > 0 && (
              <div className="max-w-[46%] text-right">
                <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-secondary">Wears well today</div>
                <div className="mt-1.5 flex flex-wrap justify-end gap-1">
                  {notes.slice(0, 4).map((n) => (
                    <Chip key={n}>{n}</Chip>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="py-3 text-[14px] text-secondary">Fetching live weather…</div>
        )}
      </section>

      {/* mood pills */}
      <div className="scrollbar-none -mx-5 mt-4 flex gap-2 overflow-x-auto px-5 pb-1">
        {MOOD_FILTERS.map((m) => (
          <button
            key={m.id}
            onClick={() => props.setMood(m.id)}
            className={`shrink-0 rounded-full px-4 py-2 text-[13px] font-semibold ring-1 transition ${
              props.mood === m.id
                ? 'bg-slateindigo text-white ring-slateindigo'
                : 'bg-white text-ink/70 ring-ice hover:text-ink'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* wardrobe */}
      <div className="mt-5 flex items-center justify-between">
        <h2 className="text-[17px] font-bold text-ink">
          Your wardrobe{' '}
          {!props.wardrobeEmpty && <span className="text-[13px] font-medium text-secondary">· {props.rankedCount} shown</span>}
        </h2>
        <button
          onClick={props.onAddCustom}
          className="flex items-center gap-1 rounded-full bg-slateindigo px-3 py-1.5 text-[12px] font-semibold text-white shadow-sm transition hover:opacity-90"
        >
          <IconPlus /> Custom
        </button>
      </div>

      {props.wardrobeEmpty ? (
        <div className="mt-3 rounded-[24px] bg-white p-6 text-center ring-1 ring-ice">
          <p className="text-[15px] font-semibold text-ink">No bottles yet</p>
          <p className="mt-1 text-[13px] text-secondary">
            Add sprays or attars from Search — they’ll be ranked daily against live weather.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <button
              onClick={props.onBrowse}
              className="rounded-full bg-slateindigo px-4 py-2 text-[13px] font-semibold text-white"
            >
              Browse catalogue
            </button>
            <button
              onClick={props.onAddCustom}
              className="rounded-full bg-pilltrack px-4 py-2 text-[13px] font-semibold text-ink"
            >
              + Custom scent
            </button>
          </div>
        </div>
      ) : props.featured === null ? (
        <div className="mt-3 rounded-[24px] bg-white p-6 text-center text-[14px] text-secondary ring-1 ring-ice">
          No scents match {MOOD_FILTERS.find((m) => m.id === props.mood)?.label} today.
        </div>
      ) : (
        <div className="mt-3 space-y-2.5">
          <FeaturedCard
            item={props.featured}
            weather={weather}
            calibration={props.calibration}
            onOpen={() => props.onOpenDetail(props.featured!)}
            onFeedback={(rating) => void props.onBottleFeedback(props.featured!, rating)}
          />
          {props.rest.map((s, i) => (
            <RankedCard key={s.record.id ?? i} rank={i + 2} item={s} onOpen={() => props.onOpenDetail(s)} onDelete={() => s.record.id && props.onDelete(s.record.id)} />
          ))}
        </div>
      )}
    </div>
  );
}

/** "How did it wear?" thumbs row (local-only feedback, Android parity). */
export function WearFeedbackPills({ onFeedback }: { onFeedback: (rating: 1 | -1) => void }) {
  const [given, setGiven] = useState<0 | 1 | -1>(0);
  const pick = (r: 1 | -1) => {
    setGiven(r);
    onFeedback(r);
  };
  return (
    <div className="mt-4 flex items-center gap-2">
      <span className="text-[12px] font-medium text-secondary">How did it wear?</span>
      <button
        onClick={() => pick(1)}
        aria-label="Worked well"
        className={`rounded-full px-3 py-1.5 text-[12px] font-semibold ring-1 transition ${
          given === 1 ? 'bg-slateindigo text-white ring-slateindigo' : 'bg-white text-ink/70 ring-ice hover:ring-slateindigo/40'
        }`}
      >
        👍 Worked
      </button>
      <button
        onClick={() => pick(-1)}
        aria-label="Too heavy"
        className={`rounded-full px-3 py-1.5 text-[12px] font-semibold ring-1 transition ${
          given === -1 ? 'bg-slateindigo text-white ring-slateindigo' : 'bg-white text-ink/70 ring-ice hover:ring-slateindigo/40'
        }`}
      >
        👎 Too heavy
      </button>
    </div>
  );
}

function FeaturedCard({
  item,
  weather,
  calibration,
  onOpen,
  onFeedback,
}: {
  item: Scored;
  weather: Weather | null;
  calibration: CommunityCalibration | null;
  onOpen: () => void;
  onFeedback: (rating: 1 | -1) => void;
}) {
  const { record, breakdown } = item;
  const badge = calibration?.badgeFor(identityOf(record, item.perfume)) ?? null;
  return (
    <article className="rounded-[24px] bg-gradient-to-br from-ice to-white p-5 ring-1 ring-ice">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-slateindigo">
            ✦ Best Match · {breakdown ? `${breakdown.total}%` : '—'}
          </div>
          <h3 className="mt-1.5 truncate text-[24px] font-bold leading-tight text-ink">{record.name}</h3>
          <p className="truncate text-[14px] text-secondary">
            {record.brand || 'Custom scent'} · {record.format === 'ATTAR' ? 'Attar / Oil' : 'Spray'} · {record.concentration}
          </p>
          {badge && (
            <span className="mt-2 inline-block rounded-full bg-slateindigo px-2.5 py-1 text-[11px] font-bold text-white">
              {badge}
            </span>
          )}
          {weather && (
            <p className="mt-2 text-[13px] font-medium text-ink/70 [font-variant-numeric:tabular-nums]">
              RealFeel {Math.round(weather.apparentTemperatureC)}° · {weather.humidityPercent}% humidity ·{' '}
              {Math.round(weather.windSpeedKmh)} km/h wind
            </p>
          )}
          <button
            onClick={onOpen}
            className="mt-4 rounded-full bg-slateindigo px-5 py-2.5 text-[14px] font-semibold text-white shadow-sm transition hover:opacity-90"
          >
            View Notes
          </button>
        </div>
        <ScoreRing value={breakdown?.total ?? null} size={104} />
      </div>
      <WearFeedbackPills key={record.id ?? record.name} onFeedback={onFeedback} />
    </article>
  );
}

function RankedCard({
  rank,
  item,
  onOpen,
  onDelete,
}: {
  rank: number;
  item: Scored;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const { record, breakdown } = item;
  return (
    <article
      onClick={onOpen}
      className="flex cursor-pointer items-center gap-3 rounded-[20px] bg-white p-4 ring-1 ring-ice transition hover:ring-slateindigo/30"
    >
      <div className="w-6 shrink-0 text-center text-[13px] font-bold text-secondary [font-variant-numeric:tabular-nums]">
        #{rank}
      </div>
      <Monogram text={record.brand || record.name} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[16px] font-semibold text-ink">{record.name}</div>
        <div className="truncate text-[12px] text-secondary">
          {record.brand || 'Custom'} · {record.format === 'ATTAR' ? 'Attar/Oil' : 'Spray'} · {record.concentration}
        </div>
      </div>
      {breakdown && (
        <span className="shrink-0 rounded-full bg-slateindigo px-2.5 py-1 text-[12px] font-bold text-white [font-variant-numeric:tabular-nums]">
          {breakdown.total}%
        </span>
      )}
      <button
        onClick={(e) => {
          e.stopPropagation();
          onDelete();
        }}
        aria-label={`Remove ${record.name}`}
        className="shrink-0 rounded-full p-2 text-secondary/70 transition hover:bg-pilltrack hover:text-ink"
      >
        <IconTrash />
      </button>
    </article>
  );
}

// ---------------------------------------------------------------------------
// SEARCH + ALL
// ---------------------------------------------------------------------------

function todayScore(hit: SearchHit, weather: Weather | null, calibration: CommunityCalibration | null): number | null {
  if (!weather) return null;
  return score(hit, weather, new Date(), calibration).total;
}

function HitCard({
  hit,
  weather,
  calibration,
  inWardrobe,
  onOpen,
  onToggle,
}: {
  hit: SearchHit;
  weather: Weather | null;
  calibration: CommunityCalibration | null;
  inWardrobe: boolean;
  onOpen: () => void;
  onToggle: () => void;
}) {
  const pct = todayScore(hit, weather, calibration);
  return (
    <article onClick={onOpen} className="cursor-pointer rounded-[20px] bg-white p-4 ring-1 ring-ice transition hover:ring-slateindigo/30">
      <div className="flex items-start gap-3">
        <Monogram text={hit.brand} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="truncate text-[16px] font-bold text-ink">{hit.name}</h3>
            {pct !== null && (
              <span className="shrink-0 rounded-full bg-slateindigo px-2.5 py-1 text-[11px] font-bold text-white [font-variant-numeric:tabular-nums]">
                {pct}% today
              </span>
            )}
          </div>
          <p className="truncate text-[12px] text-secondary">
            {hit.brand}
            {hit.year ? ` · ${hit.year}` : ''}
          </p>
          <p className="mt-1 flex items-center gap-1 text-[12px] text-secondary [font-variant-numeric:tabular-nums]">
            <IconStar /> {hit.rating.toFixed(2)} · {fmt(hit.voteCount)} votes
          </p>
          <div className="mt-2 flex flex-wrap gap-1">
            {hit.accords.map((a) => (
              <Chip key={a.name}>{a.name}</Chip>
            ))}
          </div>
        </div>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}
          aria-label={inWardrobe ? `Remove ${hit.name}` : `Add ${hit.name} to wardrobe`}
          className={`mt-0.5 shrink-0 rounded-full p-2 transition ${
            inWardrobe ? 'bg-slateindigo text-white' : 'bg-pilltrack text-slateindigo hover:bg-ice'
          }`}
        >
          {inWardrobe ? <IconCheck /> : <IconPlus />}
        </button>
      </div>
    </article>
  );
}

function CatalogueLoading() {
  return (
    <div className="mt-10 flex flex-col items-center gap-3 rounded-[24px] bg-white p-8 text-center ring-1 ring-ice">
      <div className="h-9 w-9 animate-spin rounded-full border-[3px] border-pilltrack border-t-slateindigo" />
      <p className="text-[14px] font-semibold text-ink">Loading offline catalogue…</p>
      <p className="text-[12px] text-secondary">Downloaded once (8 MB), then available fully offline.</p>
    </div>
  );
}

function SearchTab(props: {
  ready: boolean;
  error: string | null;
  rowCount: number;
  weather: Weather | null;
  wardrobe: WardrobeRecord[];
  calibration: CommunityCalibration | null;
  onOpenPerfume: (id: number) => void;
  onToggleWardrobe: (hit: SearchHit) => void;
}) {
  const [query, setQuery] = useState('');
  const debounced = useDebounced(query, 300);
  const [results, setResults] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!props.ready) return;
    let cancelled = false;
    setLoading(true);
    void searchCatalogue(debounced.trim(), 50)
      .then((r) => {
        if (!cancelled) setResults(r);
      })
      .catch(() => {
        if (!cancelled) setResults([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debounced, props.ready]);

  const inWardrobeIds = useMemo(() => new Set(props.wardrobe.map((r) => r.perfumeId)), [props.wardrobe]);
  const searching = debounced.trim().length > 0;

  return (
    <div>
      <h1 className="text-[22px] font-bold text-ink">Search fragrances</h1>
      <p className="text-[13px] text-secondary">{fmt(props.rowCount)} fragrances · instant offline search</p>
      <div className="relative mt-4">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary">
          <IconSearch />
        </span>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder='Try "Sauvage", "Dior", "vanilla"…'
          className="w-full rounded-full bg-white py-3 pl-11 pr-10 text-[15px] text-ink shadow-sm ring-1 ring-ice outline-none placeholder:text-secondary/70 focus:ring-2 focus:ring-slateindigo"
        />
        {query && (
          <button
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-secondary"
          >
            <IconX />
          </button>
        )}
      </div>

      {!props.ready && !props.error && <CatalogueLoading />}
      {props.error && (
        <div className="mt-6 rounded-[20px] bg-white p-5 text-center ring-1 ring-red-200">
          <p className="text-[14px] font-semibold text-red-600">Catalogue failed to load</p>
          <p className="mt-1 text-[12px] text-secondary">{props.error} — check your connection and reload.</p>
        </div>
      )}

      {props.ready && (
        <>
          <p className="mt-5 text-[13px] font-medium text-secondary">
            {loading
              ? 'Searching…'
              : searching
                ? `${results.length} result${results.length === 1 ? '' : 's'} for “${debounced.trim()}”`
                : 'Popular right now'}
          </p>
          <div className="mt-2.5 space-y-2.5">
            {results.map((hit) => (
              <HitCard
                key={hit.id}
                hit={hit}
                weather={props.weather}
                calibration={props.calibration}
                inWardrobe={inWardrobeIds.has(hit.id)}
                onOpen={() => props.onOpenPerfume(hit.id)}
                onToggle={() => props.onToggleWardrobe(hit)}
              />
            ))}
            {!loading && results.length === 0 && (
              <div className="rounded-[20px] bg-white p-6 text-center text-[14px] text-secondary ring-1 ring-ice">
                No matches{searching ? ` for “${debounced.trim()}”` : ''} — try a fragrance or brand name.
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function AllTab(props: {
  ready: boolean;
  weather: Weather | null;
  wardrobe: WardrobeRecord[];
  calibration: CommunityCalibration | null;
  onOpenPerfume: (id: number) => void;
  onToggleWardrobe: (hit: SearchHit) => void;
}) {
  const PAGE = 50;
  const [query, setQuery] = useState('');
  const debounced = useDebounced(query, 300);
  const [items, setItems] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const searching = debounced.trim().length > 0;

  useEffect(() => {
    if (!props.ready) return;
    let cancelled = false;
    setLoading(true);
    const load = searching
      ? searchCatalogue(debounced.trim(), 100)
      : getPopularPage(0, PAGE);
    void load
      .then((r) => {
        if (cancelled) return;
        setItems(r);
        setHasMore(!searching && r.length === PAGE);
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

  const loadMore = async () => {
    if (loading || searching) return;
    setLoading(true);
    try {
      const r = await getPopularPage(items.length, PAGE);
      setItems((prev) => [...prev, ...r]);
      setHasMore(r.length === PAGE);
    } catch {
      /* keep current list */
    } finally {
      setLoading(false);
    }
  };

  const inWardrobeIds = useMemo(() => new Set(props.wardrobe.map((r) => r.perfumeId)), [props.wardrobe]);

  return (
    <div>
      <h1 className="text-[22px] font-bold text-ink">All fragrances</h1>
      <p className="text-[13px] text-secondary">140,228 fragrances · ranked by community votes</p>
      <div className="relative mt-4">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-secondary">
          <IconSearch />
        </span>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search the full catalogue…"
          className="w-full rounded-full bg-white py-3 pl-11 pr-10 text-[15px] text-ink shadow-sm ring-1 ring-ice outline-none placeholder:text-secondary/70 focus:ring-2 focus:ring-slateindigo"
        />
        {query && (
          <button
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-secondary"
          >
            <IconX />
          </button>
        )}
      </div>

      {!props.ready && <CatalogueLoading />}
      {props.ready && (
        <>
          <p className="mt-5 text-[13px] font-medium text-secondary">
            {searching
              ? `${items.length} result${items.length === 1 ? '' : 's'} for “${debounced.trim()}”`
              : `Browsing · ${items.length} loaded`}
          </p>
          <div className="mt-2.5 space-y-2.5">
            {items.map((hit) => (
              <HitCard
                key={hit.id}
                hit={hit}
                weather={props.weather}
                calibration={props.calibration}
                inWardrobe={inWardrobeIds.has(hit.id)}
                onOpen={() => props.onOpenPerfume(hit.id)}
                onToggle={() => props.onToggleWardrobe(hit)}
              />
            ))}
            {loading && (
              <div className="flex justify-center py-4">
                <div className="h-7 w-7 animate-spin rounded-full border-[3px] border-pilltrack border-t-slateindigo" />
              </div>
            )}
            {!loading && items.length === 0 && (
              <div className="rounded-[20px] bg-white p-6 text-center text-[14px] text-secondary ring-1 ring-ice">
                No matches — try another search.
              </div>
            )}
            {!searching && hasMore && items.length > 0 && (
              <button
                onClick={() => void loadMore()}
                disabled={loading}
                className="w-full rounded-full bg-white py-3 text-[14px] font-semibold text-slateindigo ring-1 ring-ice transition hover:bg-ice disabled:opacity-50"
              >
                Load more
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

function layeringPerfumeOf(p: WebPerfume): LayeringPerfume {
  return {
    name: p.name, brand: p.brand, accords: p.accords,
    notesTop: p.notesTop, notesMiddle: p.notesMiddle, notesBase: p.notesBase,
    longevity: p.longevity, sillage: p.sillage,
  };
}

async function buildScentFromRecord(record: WardrobeRecord, cache: Record<number, WebPerfume>): Promise<LayeringScent | null> {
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

function LabSlot(props: {
  label: string;
  scent: LayeringScent | null;
  wardrobe: WardrobeRecord[];
  cache: Record<number, WebPerfume>;
  ready: boolean;
  onPick: (s: LayeringScent) => void;
  onClear: () => void;
  onChange: (s: LayeringScent) => void;
}) {
  const [mode, setMode] = useState<'wardrobe' | 'catalogue'>('wardrobe');
  const [query, setQuery] = useState('');
  const debounced = useDebounced(query, 300);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [busy, setBusy] = useState(false);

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

  if (props.scent) {
    const s = props.scent;
    return (
      <section className="rounded-[20px] bg-white p-4 ring-1 ring-ice">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-secondary">{props.label}</p>
            <h3 className="truncate text-[16px] font-bold text-ink">{scentDisplayName(s)}</h3>
            <p className="truncate text-[12px] text-secondary">{s.perfume.brand || '—'}</p>
          </div>
          <button onClick={props.onClear} aria-label="Clear selection" className="rounded-full bg-pilltrack p-1.5 text-secondary">
            <IconX />
          </button>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {(['SPRAY', 'ATTAR'] as const).map((f) => (
            <button
              key={f}
              onClick={() => props.onChange({ ...s, format: f, concentration: f === 'ATTAR' ? 'Attar' : s.concentration === 'Attar' ? 'EDP' : s.concentration })}
              className={`rounded-2xl px-3 py-2 text-[12px] font-semibold ring-1 transition ${
                s.format === f ? 'bg-ice text-slateindigo ring-slateindigo/40' : 'bg-white text-ink/70 ring-ice'
              }`}
            >
              {f === 'SPRAY' ? 'Spray' : 'Attar / Oil'}
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {CONCENTRATIONS.map((c) => (
            <button
              key={c}
              onClick={() => props.onChange({ ...s, concentration: c })}
              className={`rounded-full px-3 py-1 text-[12px] font-semibold ring-1 transition ${
                s.concentration === c ? 'bg-slateindigo text-white ring-slateindigo' : 'bg-white text-ink/70 ring-ice'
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
    <section className="rounded-[20px] bg-white p-4 ring-1 ring-ice">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-secondary">{props.label} — pick a scent</p>
        <div className="flex rounded-full bg-pilltrack p-0.5 text-[11px] font-semibold">
          {(['wardrobe', 'catalogue'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={`rounded-full px-2.5 py-1 capitalize transition ${mode === m ? 'bg-white text-slateindigo shadow-sm' : 'text-secondary'}`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>
      {busy && <p className="py-3 text-center text-[12px] text-secondary">Loading…</p>}
      {mode === 'wardrobe' && !busy && (
        <div className="mt-3 space-y-1.5">
          {props.wardrobe.length === 0 && (
            <p className="py-2 text-[13px] text-secondary">Your wardrobe is empty — switch to Catalogue search.</p>
          )}
          {props.wardrobe.map((r) => (
            <button
              key={r.id ?? `${r.perfumeId}-${r.name}`}
              onClick={() => void pickRecord(r)}
              className="flex w-full items-center gap-2.5 rounded-2xl bg-[#F7F8FC] px-3 py-2.5 text-left ring-1 ring-ice transition hover:ring-slateindigo/40"
            >
              <Monogram text={r.brand || r.name} size={34} />
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-semibold text-ink">{r.name}</span>
                <span className="block truncate text-[11px] text-secondary">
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
            className="w-full rounded-full bg-[#F7F8FC] px-4 py-2.5 text-[14px] text-ink ring-1 ring-ice outline-none placeholder:text-secondary/70 focus:ring-2 focus:ring-slateindigo"
          />
          <div className="mt-2 space-y-1.5">
            {hits.map((h) => (
              <button
                key={h.id}
                onClick={() => void pickHit(h)}
                className="flex w-full items-center gap-2.5 rounded-2xl bg-[#F7F8FC] px-3 py-2.5 text-left ring-1 ring-ice transition hover:ring-slateindigo/40"
              >
                <Monogram text={h.brand} size={34} />
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-semibold text-ink">{h.name}</span>
                  <span className="block truncate text-[11px] text-secondary">
                    {h.brand} · ★ {h.rating.toFixed(2)} · {fmt(h.voteCount)} votes
                  </span>
                </span>
              </button>
            ))}
            {debounced.trim() !== '' && hits.length === 0 && !busy && (
              <p className="py-2 text-center text-[12px] text-secondary">No matches.</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function LabTab(props: {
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
  };

  return (
    <div>
      <h1 className="text-[22px] font-bold text-ink">Layering Lab</h1>
      <p className="text-[13px] text-secondary">
        Pair a base with a topper — 100% offline, deterministic, tuned by community calibration
        {props.calibration ? ` (${props.calibration.bottles.length} bottles · ${props.calibration.combos.length} proven pairs)` : ''}.
      </p>

      <div className="mt-4 space-y-3">
        <LabSlot
          label="Base · worn first"
          scent={base}
          wardrobe={props.wardrobe}
          cache={props.perfumeCache}
          ready={props.ready}
          onPick={setBase}
          onClear={() => setBase(null)}
          onChange={setBase}
        />
        <LabSlot
          label="Topper · layered on top"
          scent={topper}
          wardrobe={props.wardrobe}
          cache={props.perfumeCache}
          ready={props.ready}
          onPick={setTopper}
          onClear={() => setTopper(null)}
          onChange={setTopper}
        />
      </div>

      <button
        disabled={!base || !topper}
        onClick={() => base && topper && analyze(base, topper)}
        className="mt-4 w-full rounded-full bg-slateindigo py-3.5 text-[15px] font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-40"
      >
        Analyze pairing
      </button>

      {result && (
        <section className="mt-4 rounded-[24px] bg-white p-5 ring-1 ring-ice">
          <div className="flex items-center gap-4">
            <ScoreRing value={result.compatibilityScore} size={116} />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-slateindigo">Compatibility</p>
              <h3 className="mt-1 text-[22px] font-bold leading-tight text-ink">{result.verdict}</h3>
              <p className="mt-1 text-[13px] font-medium text-ink/70 [font-variant-numeric:tabular-nums]">
                Today’s Air Fit · {result.weatherFitScore}
                {result.weatherDescription ? ` — ${result.weatherDescription}` : ''}
              </p>
              {result.communityBadge && (
                <span className="mt-2 inline-block rounded-full bg-slateindigo px-2.5 py-1 text-[11px] font-bold text-white">
                  {result.communityBadge}
                </span>
              )}
              {result.personalBias !== 0 && (
                <span className="ml-1.5 inline-block rounded-full bg-pilltrack px-2.5 py-1 text-[11px] font-semibold text-ink/70">
                  Your bias {result.personalBias > 0 ? `+${result.personalBias}` : result.personalBias}
                </span>
              )}
            </div>
          </div>

          {result.communityInsight && (
            <p className="mt-4 rounded-2xl bg-ice/60 px-4 py-3 text-[13px] leading-relaxed text-ink/80 ring-1 ring-ice">
              {result.communityInsight}
            </p>
          )}

          <SectionTitle>Application order</SectionTitle>
          <p className="mt-2 rounded-2xl bg-[#F7F8FC] px-4 py-3 text-[13.5px] leading-relaxed text-ink/85 ring-1 ring-ice">
            {result.suggestedApplication}
          </p>

          <SectionTitle>Expected scent profile</SectionTitle>
          <ul className="mt-2 space-y-1.5">
            {result.expectedProfile.map((line) => (
              <li key={line} className="flex gap-2 text-[13.5px] leading-snug text-ink/80">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-slateindigo" />
                {line}
              </li>
            ))}
          </ul>

          {result.combinedAccords.length > 0 && (
            <>
              <SectionTitle>Blended accords</SectionTitle>
              <div className="mt-2 space-y-2.5 rounded-[20px] bg-[#F7F8FC] p-4 ring-1 ring-ice">
                {result.combinedAccords.map((a) => (
                  <Bar key={a.name} label={cap(a.name)} value={a.score} />
                ))}
              </div>
            </>
          )}

          {result.warnings.length > 0 && (
            <>
              <SectionTitle>Watch-outs</SectionTitle>
              <ul className="mt-2 space-y-1.5">
                {result.warnings.map((w) => (
                  <li key={w} className="flex gap-2 text-[13px] leading-snug text-red-700">
                    <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />
                    {w}
                  </li>
                ))}
              </ul>
            </>
          )}

          <div className="mt-5 flex items-center gap-2">
            <WearFeedbackPills
              key={`${result.base.perfume.name}|${result.top.perfume.name}`}
              onFeedback={(rating) => {
                void (async () => {
                  await recordPairFeedback(
                    { name: result.base.perfume.name, brand: result.base.perfume.brand, accords: result.base.perfume.accords },
                    { name: result.top.perfume.name, brand: result.top.perfume.brand, accords: result.top.perfume.accords },
                    rating,
                    props.weather,
                  );
                  await props.onWearFeedbackChange();
                  props.notify(rating > 0 ? 'Noted — this pairing gets a personal boost 👍' : 'Noted — we’ll temper this pairing');
                })();
              }}
            />
            <button
              onClick={() => analyze(result.top, result.base)}
              className="ml-auto shrink-0 rounded-full bg-pilltrack px-3.5 py-2 text-[12px] font-semibold text-ink transition hover:bg-ice"
            >
              Swap order
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// DETAIL SHEET
// ---------------------------------------------------------------------------

function BreakdownBlock({ breakdown, weather }: { breakdown: ScoreBreakdown; weather: Weather | null }) {
  return (
    <section className="mt-4 rounded-[24px] bg-white p-5 ring-1 ring-ice">
      <div className="flex items-center gap-4">
        <ScoreRing value={breakdown.total} size={116} />
        <div className="min-w-0 flex-1">
          <h3 className="text-[16px] font-bold text-ink">Today’s suitability</h3>
          <p className="text-[12px] text-secondary [font-variant-numeric:tabular-nums]">
            {weather
              ? `${Math.round(weather.apparentTemperatureC)}°C RealFeel · ${weather.humidityPercent}% humidity · ${Math.round(weather.windSpeedKmh)} km/h wind`
              : 'Weather unavailable'}
          </p>
          <div className="mt-3 space-y-2.5">
            <Bar label="Seasonal votes (40%)" value={breakdown.seasonal} />
            <Bar label="Accord physics (35%)" value={breakdown.accordPhysics} />
            <Bar label="Humidity / wind (25%)" value={breakdown.projection} />
          </div>
        </div>
      </div>
      <ul className="mt-4 space-y-1.5">
        {breakdown.notes.map((n) => (
          <li key={n} className="flex gap-2 text-[13px] leading-snug text-ink/75">
            <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-slateindigo" />
            {n}
          </li>
        ))}
      </ul>
    </section>
  );
}

function DetailSheet(props: {
  detail: NonNullable<DetailState>;
  weather: Weather | null;
  wardrobe: WardrobeRecord[];
  calibration: CommunityCalibration | null;
  wearFeedback: WearFeedbackRecord[];
  onClose: () => void;
  onWardrobeChanged: () => Promise<void>;
  notify: (msg: string) => void;
}) {
  const { detail, weather, wardrobe, calibration, wearFeedback } = props;
  const [perfume, setPerfume] = useState<WebPerfume | null>(null);
  const [loading, setLoading] = useState(detail.kind === 'catalogue');
  const [format, setFormat] = useState<'SPRAY' | 'ATTAR'>('SPRAY');
  const [concentration, setConcentration] = useState('EDP');

  useEffect(() => {
    if (detail.kind !== 'catalogue') return;
    let cancelled = false;
    setLoading(true);
    setPerfume(null);
    void getPerfumeById(detail.id)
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
  }, [detail]);

  useEffect(() => {
    setFormat('SPRAY');
    setConcentration('EDP');
  }, [detail]);

  const existing =
    detail.kind === 'catalogue' ? wardrobe.find((r) => r.perfumeId === detail.id) : undefined;

  const toggleWardrobe = async () => {
    if (detail.kind !== 'catalogue' || !perfume) return;
    if (existing?.id) {
      await removeFromWardrobe(existing.id);
      await props.onWardrobeChanged();
      props.notify('Removed from wardrobe');
      return;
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
    setFormat('SPRAY');
    setConcentration('EDP');
  };

  const customBreakdown =
    detail.kind === 'custom' && weather
      ? scoreWardrobe(
          detail.record,
          null,
          weather,
          new Date(),
          calibration,
          bottleBias(wearFeedback, feedbackLikeOf(detail.record, null), weather.apparentTemperatureC, weather.humidityPercent),
        )
      : null;
  const catalogueBreakdown =
    perfume && weather
      ? score(
          perfume,
          weather,
          new Date(),
          calibration,
          bottleBias(wearFeedback, feedbackLikeOf({ perfumeId: perfume.id, name: perfume.name, brand: perfume.brand } as WardrobeRecord, perfume), weather.apparentTemperatureC, weather.humidityPercent),
        )
      : null;
  const breakdown = detail.kind === 'custom' ? customBreakdown : catalogueBreakdown;
  const title = detail.kind === 'custom' ? detail.record.name : (perfume?.name ?? 'Fragrance');

  return (
    <Sheet title={title} onClose={props.onClose}>
      {loading && (
        <div className="flex flex-col items-center gap-3 py-10">
          <div className="h-9 w-9 animate-spin rounded-full border-[3px] border-pilltrack border-t-slateindigo" />
          <p className="text-[13px] text-secondary">Loading fragrance…</p>
        </div>
      )}

      {detail.kind === 'custom' && (
        <div>
          <p className="text-[13px] text-secondary">
            {detail.record.brand || 'Custom scent'} · {detail.record.format === 'ATTAR' ? 'Attar / Oil' : 'Spray'} ·{' '}
            {detail.record.concentration}
          </p>
          {breakdown && <BreakdownBlock breakdown={breakdown} weather={weather} />}
          <SectionTitle>Main accords</SectionTitle>
          <div className="mt-2 space-y-2.5 rounded-[20px] bg-white p-4 ring-1 ring-ice">
            {parseWeighted(detail.record.customAccords).map((a) => (
              <Bar key={a.name} label={cap(a.name)} value={a.score} />
            ))}
            {detail.record.customAccords.trim() === '' && (
              <p className="text-[13px] text-secondary">No accords declared — scored as aromatic.</p>
            )}
          </div>
          <button
            onClick={async () => {
              if (detail.record.id) await removeFromWardrobe(detail.record.id);
              await props.onWardrobeChanged();
              props.notify('Removed from wardrobe');
              props.onClose();
            }}
            className="mt-6 w-full rounded-full bg-white py-3 text-[14px] font-semibold text-red-600 ring-1 ring-red-200 transition hover:bg-red-50"
          >
            Remove from wardrobe
          </button>
        </div>
      )}

      {!loading && detail.kind === 'catalogue' && perfume && (
        <div>
          {/* header card */}
          <div className="rounded-[24px] bg-gradient-to-br from-ice to-white p-5 ring-1 ring-ice">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-slateindigo">{perfume.brand}</p>
            <h3 className="mt-1 text-[26px] font-bold leading-tight text-ink">{perfume.name}</h3>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-[13px] text-secondary [font-variant-numeric:tabular-nums]">
              <IconStar /> {perfume.rating.toFixed(2)} <span>·</span> {fmt(perfume.voteCount)} votes
              {perfume.year ? <span>· {perfume.year}</span> : null}
              <span>· {cap(perfume.gender)}</span>
            </p>
            {perfume.perfumer.length > 0 && (
              <p className="mt-0.5 text-[12px] text-secondary">Perfumer: {perfume.perfumer.join(', ')}</p>
            )}
            {calibration?.badgeFor(perfume) && (
              <span className="mt-2.5 inline-block rounded-full bg-slateindigo px-2.5 py-1 text-[11px] font-bold text-white">
                {calibration.badgeFor(perfume)}
              </span>
            )}
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Chip>Longevity {perfume.longevity.toFixed(1)}/5</Chip>
              <Chip>Sillage {perfume.sillage.toFixed(1)}/5</Chip>
              <Chip>Value {perfume.priceValue.toFixed(1)}/5</Chip>
            </div>
          </div>

          {breakdown && <BreakdownBlock breakdown={breakdown} weather={weather} />}

          {/* add to wardrobe */}
          <SectionTitle>Add to my wardrobe</SectionTitle>
          <div className="mt-2 rounded-[20px] bg-white p-4 ring-1 ring-ice">
            <div className="grid grid-cols-2 gap-2">
              {(['SPRAY', 'ATTAR'] as const).map((f) => (
                <button
                  key={f}
                  disabled={!!existing}
                  onClick={() => {
                    setFormat(f);
                    setConcentration(f === 'ATTAR' ? 'Attar' : 'EDP');
                  }}
                  className={`rounded-2xl px-3 py-2.5 text-[13px] font-semibold ring-1 transition disabled:opacity-60 ${
                    (existing ? existing.format : format) === f
                      ? 'bg-ice text-slateindigo ring-slateindigo/40'
                      : 'bg-white text-ink/70 ring-ice'
                  }`}
                >
                  {f === 'SPRAY' ? 'Spray / Alcohol spray' : 'Attar / Oil'}
                </button>
              ))}
            </div>
            <p className="mt-4 text-[12px] font-semibold text-secondary">Concentration</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {CONCENTRATIONS.map((c) => (
                <button
                  key={c}
                  disabled={!!existing}
                  onClick={() => setConcentration(c)}
                  className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold ring-1 transition disabled:opacity-60 ${
                    (existing ? existing.concentration : concentration) === c
                      ? 'bg-slateindigo text-white ring-slateindigo'
                      : 'bg-white text-ink/70 ring-ice'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
            <button
              onClick={() => void toggleWardrobe()}
              className={`mt-4 flex w-full items-center justify-center gap-2 rounded-full py-3 text-[14px] font-semibold text-white transition ${
                existing ? 'bg-white text-red-600 ring-1 ring-red-200 hover:bg-red-50' : 'bg-slateindigo hover:opacity-90'
              }`}
            >
              {existing ? '✓ In your wardrobe — Remove' : '+ Add to wardrobe'}
            </button>
          </div>

          {/* accords */}
          <SectionTitle>Main accords</SectionTitle>
          <div className="mt-2 space-y-2.5 rounded-[20px] bg-white p-4 ring-1 ring-ice">
            {perfume.accords.map((a) => (
              <Bar key={a.name} label={cap(a.name)} value={a.score} />
            ))}
          </div>

          {/* notes */}
          <SectionTitle>Notes</SectionTitle>
          <div className="mt-2 space-y-3 rounded-[20px] bg-white p-4 ring-1 ring-ice">
            {(
              [
                ['Top', perfume.notesTop],
                ['Middle', perfume.notesMiddle],
                ['Base', perfume.notesBase],
              ] as const
            ).map(([label, list]) => (
              <div key={label}>
                <p className="text-[12px] font-semibold text-secondary">{label}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {list.length > 0 ? list.map((n) => <Chip key={n}>{n}</Chip>) : <span className="text-[12px] text-secondary">—</span>}
                </div>
              </div>
            ))}
          </div>

          {/* community seasons */}
          <SectionTitle>Community seasons</SectionTitle>
          <div className="mt-2 space-y-2.5 rounded-[20px] bg-white p-4 ring-1 ring-ice">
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
        <p className="py-8 text-center text-[14px] text-secondary">Fragrance not found in the offline catalogue.</p>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// CUSTOM SCENT SHEET
// ---------------------------------------------------------------------------

function CustomScentSheet({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [format, setFormat] = useState<'SPRAY' | 'ATTAR'>('SPRAY');
  const [concentration, setConcentration] = useState('EDP');
  const [season, setSeason] = useState('ALL_SEASON');
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const toggle = (a: string) =>
    setSelected((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a].slice(0, 8)));

  const save = async () => {
    if (!name.trim()) {
      setError('Give your scent a name.');
      return;
    }
    setSaving(true);
    try {
      await addToWardrobe({
        perfumeId: 0,
        name: name.trim(),
        brand: brand.trim(),
        format,
        concentration,
        sizeMl: null,
        customAccords: encodeCustomAccords(selected),
        primarySeason: season,
        addedAt: Date.now(),
      });
      await onSaved();
    } catch {
      setError('Could not save — please try again.');
      setSaving(false);
    }
  };

  const inputCls =
    'mt-1.5 w-full rounded-2xl bg-[#F7F8FC] px-4 py-3 text-[15px] text-ink ring-1 ring-ice outline-none focus:ring-2 focus:ring-slateindigo';

  return (
    <Sheet title="Add custom scent" onClose={onClose}>
      <label className="block text-[13px] font-semibold text-ink">
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Royal Oud" className={inputCls} maxLength={60} />
      </label>
      <label className="mt-4 block text-[13px] font-semibold text-ink">
        Brand <span className="font-normal text-secondary">(optional)</span>
        <input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="e.g. Test Lab" className={inputCls} maxLength={40} />
      </label>

      <SectionTitle>Type</SectionTitle>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {(['SPRAY', 'ATTAR'] as const).map((f) => (
          <button
            key={f}
            onClick={() => {
              setFormat(f);
              setConcentration(f === 'ATTAR' ? 'Attar' : 'EDP');
            }}
            className={`rounded-2xl px-3 py-2.5 text-[13px] font-semibold ring-1 transition ${
              format === f ? 'bg-ice text-slateindigo ring-slateindigo/40' : 'bg-white text-ink/70 ring-ice'
            }`}
          >
            {f === 'SPRAY' ? 'Spray' : 'Attar / Oil'}
          </button>
        ))}
      </div>

      <SectionTitle>Concentration</SectionTitle>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {CONCENTRATIONS.map((c) => (
          <button
            key={c}
            onClick={() => setConcentration(c)}
            className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold ring-1 transition ${
              concentration === c ? 'bg-slateindigo text-white ring-slateindigo' : 'bg-white text-ink/70 ring-ice'
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      <SectionTitle>Main accords {selected.length > 0 && <span className="normal-case text-slateindigo">· {selected.length} picked</span>}</SectionTitle>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {CUSTOM_ACCORDS.map((a) => (
          <button
            key={a}
            onClick={() => toggle(a)}
            className={`rounded-full px-3 py-1.5 text-[13px] font-medium ring-1 transition ${
              selected.includes(a) ? 'bg-slateindigo text-white ring-slateindigo' : 'bg-white text-ink/70 ring-ice'
            }`}
          >
            {selected.includes(a) ? '✓ ' : ''}
            {cap(a)}
          </button>
        ))}
      </div>

      <SectionTitle>Primary season</SectionTitle>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {SEASON_OPTIONS.map((s) => (
          <button
            key={s.id}
            onClick={() => setSeason(s.id)}
            className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold ring-1 transition ${
              season === s.id ? 'bg-slateindigo text-white ring-slateindigo' : 'bg-white text-ink/70 ring-ice'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {error && <p className="mt-4 text-[13px] font-medium text-red-600">{error}</p>}
      <button
        onClick={() => void save()}
        disabled={saving}
        className="mt-6 w-full rounded-full bg-slateindigo py-3.5 text-[15px] font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
      >
        {saving ? 'Saving…' : 'Save to wardrobe'}
      </button>
      <p className="mt-3 text-center text-[12px] text-secondary">
        Custom scents rank instantly alongside catalogue bottles.
      </p>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// PRIVACY / BACKUP MODAL
// ---------------------------------------------------------------------------

function PrivacySheet(props: {
  wardrobeCount: number;
  wearCount: number;
  onClose: () => void;
  onImported: (msg: string) => Promise<void>;
  onReset: () => Promise<void>;
  onResetWear: () => Promise<void>;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmWear, setConfirmWear] = useState(false);
  const [busy, setBusy] = useState(false);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      const text = await f.text();
      const r = await importWardrobeJSON(text);
      const msg = r.imported > 0
        ? `Imported ${r.imported} scent(s)${r.skipped ? ` · ${r.skipped} skipped` : ''}`
        : 'No valid scents found in that file';
      await props.onImported(msg);
    } catch (e) {
      await props.onImported(e instanceof Error ? e.message : 'Import failed');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <Sheet title="100% Private & Free" onClose={props.onClose}>
      <div className="flex items-center gap-3 rounded-[20px] bg-ice/70 p-4 ring-1 ring-ice">
        <span className="rounded-full bg-white p-2.5 text-slateindigo ring-1 ring-ice">
          <IconShield />
        </span>
        <p className="text-[13px] leading-snug text-ink/80">
          No accounts, no ads, no analytics or tracking. Everything stays in this browser.
        </p>
      </div>
      <ul className="mt-4 space-y-2.5 text-[13.5px] leading-relaxed text-ink/80">
        <li>
          <strong className="text-ink">Local storage only.</strong> Your wardrobe and weather cache live in
          IndexedDB on this device — never uploaded anywhere.
        </li>
        <li>
          <strong className="text-ink">Offline catalogue.</strong> The 140,228-fragrance database downloads once
          (8 MB) and then works fully offline.
        </li>
        <li>
          <strong className="text-ink">Location stays approximate.</strong> Coordinates are rounded to 2 decimal
          places and sent only over HTTPS to Open-Meteo when you refresh weather.
        </li>
        <li>
          <strong className="text-ink">Yours to keep.</strong> Export a JSON backup anytime and import it on any
          browser or device.
        </li>
      </ul>

      <p className="mt-5 text-[13px] font-semibold text-ink">
        Wardrobe backup <span className="font-normal text-secondary">· {props.wardrobeCount} scent(s) on this device</span>
      </p>
      <div className="mt-2.5 grid grid-cols-2 gap-2">
        <button
          onClick={() => void downloadWardrobeBackup()}
          className="flex items-center justify-center gap-2 rounded-full bg-slateindigo py-3 text-[14px] font-semibold text-white transition hover:opacity-90"
        >
          <IconDownload /> Export (.json)
        </button>
        <button
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="flex items-center justify-center gap-2 rounded-full bg-pilltrack py-3 text-[14px] font-semibold text-ink transition hover:bg-ice disabled:opacity-50"
        >
          <IconUpload /> Import (.json)
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => void onFile(e.target.files?.[0])}
      />

      <div className="mt-6 border-t border-pilltrack pt-4">
        <p className="text-[13px] font-semibold text-ink">
          Wear feedback{' '}
          <span className="font-normal text-secondary">
            · {props.wearCount} local entr{props.wearCount === 1 ? 'y' : 'ies'} shaping your personal bias
          </span>
        </p>
        {confirmWear ? (
          <div className="mt-2 flex items-center gap-2">
            <p className="flex-1 text-[13px] text-red-600">Forget all wear feedback? Scores return to community-only.</p>
            <button
              onClick={async () => {
                await props.onResetWear();
                setConfirmWear(false);
              }}
              className="rounded-full bg-red-600 px-4 py-2 text-[13px] font-semibold text-white"
            >
              Reset
            </button>
            <button
              onClick={() => setConfirmWear(false)}
              className="rounded-full bg-pilltrack px-4 py-2 text-[13px] font-semibold text-ink"
            >
              Keep
            </button>
          </div>
        ) : (
          <button
            onClick={() => setConfirmWear(true)}
            className="mt-1.5 text-[13px] font-medium text-red-600 underline-offset-2 hover:underline"
          >
            Reset wear feedback…
          </button>
        )}
      </div>

      <div className="mt-6 rounded-[20px] bg-[#F7F8FC] p-4 ring-1 ring-ice">
        <p className="text-[13px] font-semibold text-ink">About FragWeather</p>
        <p className="mt-1 text-[13px] text-secondary">
          Crafted by <span className="font-semibold text-ink">Nazmul Arnob</span>
        </p>
        <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px]">
          <a href="https://github.com/codeblocker28" target="_blank" rel="noreferrer" className="font-medium text-slateindigo hover:underline">
            GitHub · @codeblocker28
          </a>
          <a href="https://www.linkedin.com/in/md-nazmul-hossain-arnob" target="_blank" rel="noreferrer" className="font-medium text-slateindigo hover:underline">
            LinkedIn
          </a>
          <a href="mailto:codeblocker28@gmail.com" className="font-medium text-slateindigo hover:underline">
            codeblocker28@gmail.com
          </a>
          <a href="https://www.instagram.com/arnob_onlypains" target="_blank" rel="noreferrer" className="font-medium text-slateindigo hover:underline">
            Instagram · @arnob_onlypains
          </a>
        </div>
        <p className="mt-3 text-[11px] text-secondary">
          Version 1.1.0 · Offline catalogue: 140,228 fragrances · Weather: Open-Meteo
        </p>
      </div>

      <div className="mt-6 border-t border-pilltrack pt-4">
        {confirmReset ? (
          <div className="flex items-center gap-2">
            <p className="flex-1 text-[13px] text-red-600">Remove all {props.wardrobeCount} scent(s)? This can’t be undone.</p>
            <button
              onClick={async () => {
                await props.onReset();
                setConfirmReset(false);
              }}
              className="rounded-full bg-red-600 px-4 py-2 text-[13px] font-semibold text-white"
            >
              Clear all
            </button>
            <button
              onClick={() => setConfirmReset(false)}
              className="rounded-full bg-pilltrack px-4 py-2 text-[13px] font-semibold text-ink"
            >
              Keep
            </button>
          </div>
        ) : (
          <button
            onClick={() => setConfirmReset(true)}
            className="text-[13px] font-medium text-red-600 underline-offset-2 hover:underline"
          >
            Clear wardrobe…
          </button>
        )}
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// LOCATION SHEET
// ---------------------------------------------------------------------------

function LocationSheet(props: {
  busy: boolean;
  onClose: () => void;
  onUseGps: () => void;
  onPick: (c: CityResult) => void;
}) {
  const [query, setQuery] = useState('');
  const debounced = useDebounced(query, 350);
  const [results, setResults] = useState<CityResult[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const q = debounced.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void searchCities(q)
      .then((r) => {
        if (!cancelled) setResults(r);
      })
      .catch(() => {
        if (!cancelled) setResults([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debounced]);

  return (
    <Sheet title="Location" onClose={props.onClose}>
      <button
        onClick={props.onUseGps}
        disabled={props.busy}
        className="flex w-full items-center justify-center gap-2 rounded-full bg-slateindigo py-3.5 text-[15px] font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
      >
        <IconPin /> {props.busy ? 'Locating…' : 'Use my location'}
      </button>
      <p className="mt-2 text-center text-[12px] text-secondary">
        Browser geolocation, rounded to ~1 km. Only sent to Open-Meteo to fetch weather.
      </p>

      <SectionTitle>Or search a city</SectionTitle>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="City name…"
        className="mt-2 w-full rounded-full bg-[#F7F8FC] px-4 py-3 text-[15px] text-ink ring-1 ring-ice outline-none placeholder:text-secondary/70 focus:ring-2 focus:ring-slateindigo"
      />
      <div className="mt-3 space-y-2">
        {loading && <p className="py-2 text-center text-[13px] text-secondary">Searching…</p>}
        {!loading &&
          results.map((c) => (
            <button
              key={`${c.latitude}-${c.longitude}-${c.label}`}
              onClick={() => props.onPick(c)}
              className="flex w-full items-center gap-3 rounded-[18px] bg-white px-4 py-3 text-left ring-1 ring-ice transition hover:ring-slateindigo/40"
            >
              <span className="text-slateindigo">
                <IconPin />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-semibold text-ink">{c.name}</span>
                <span className="block truncate text-[12px] text-secondary">{c.label}</span>
              </span>
            </button>
          ))}
        {!loading && debounced.trim().length >= 2 && results.length === 0 && (
          <p className="py-2 text-center text-[13px] text-secondary">No cities found for “{debounced.trim()}”.</p>
        )}
      </div>
    </Sheet>
  );
}
