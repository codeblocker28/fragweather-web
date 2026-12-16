import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  encodeCustomAccords,
  parseWeighted,
  recommendedNotes,
  score,
  scoreWardrobe,
  seasonFor,
  type ScoreBreakdown,
} from './lib/scoring';
import {
  getConcentrationFamily,
  getPerfumeById,
  getPopularPage,
  initCatalogue,
  retryCatalogueLoad,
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
  parseSavedPlace,
  reverseGeocodeCity,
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
  IconSpray,
  IconStar,
  IconTrash,
  IconUpload,
  IconX,
  Monogram,
  ScoreRing,
  SectionTitle,
  Sheet,
  TestSprayButton,
  WearEvolutionCard,
  WearFeedbackPills,
  cap,
  feedbackLikeOf,
  seasonLabel,
  sign,
  trackGlow,
  fmt,
} from './components/ui';
import { useDebounced } from './lib/hooks';
import type { DetailState } from './components/detail';

// Heavy views load on demand so the initial Studio chunk stays lean.
const CatalogueView = lazy(() => import('./components/catalogue').then((m) => ({ default: m.CatalogueView })));
const LabTab = lazy(() => import('./components/lab').then((m) => ({ default: m.LabTab })));
const AboutView = lazy(() => import('./components/about').then((m) => ({ default: m.AboutView })));
const DetailSheet = lazy(() => import('./components/detail').then((m) => ({ default: m.DetailSheet })));
const ViewFallback = () => <div className="p-6 text-center text-[13px] text-sub">Loading…</div>;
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
import { computeSuitability } from './lib/detailScoring';
import { simulateWearEvolution, type WearEvolutionInput } from './lib/wearEvolution';
import {
  bottleBias,
  getAllWearFeedback,
  latestBottleRating,
  latestPairRating,
  pairBias,
  resetWearFeedback,
  toggleBottleFeedback,
  togglePairFeedback,
  type FeedbackPerfume,
  type WearFeedbackRecord,
} from './lib/wearFeedback';
import { atomizer, paletteForAccords } from './lib/atomizer';
import {
  OCCASIONS,
  blendedTotal,
  formatDelta,
  occasionFit,
  occasionSubtitle,
  subLabelForCard,
  type OccasionFitResult,
  type OccasionId,
} from './lib/occasion';
import {
  ATTAR_CONCENTRATIONS,
  SPRAY_CONCENTRATIONS,
  buildFamilyVariants,
  concentrationLabel,
  isAttarProduct,
  type FamilyVariant,
} from './lib/concentrations';

type View = 'studio' | 'catalogue' | 'wardrobe' | 'lab' | 'about';

interface Scored {
  record: WardrobeRecord;
  perfume: WebPerfume | null;
  breakdown: ScoreBreakdown | null;
  terms: string[];
  displayTotal: number | null;
  occasionFit: OccasionFitResult | null;
  occasionLabel: string | null;
  occasionDelta: number;
  wearRating: 1 | -1 | 0;
}

const DHAKA = { latitude: 23.81, longitude: 90.41 };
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


function identityOf(record: WardrobeRecord, perfume: WebPerfume | null): {
  name: string;
  brand: string;
  winter?: number;
  spring?: number;
  summer?: number;
  autumn?: number;
  longevity?: number;
  sillage?: number;
  accords?: WebPerfume['accords'];
} {
  return perfume
    ? {
        name: perfume.name,
        brand: perfume.brand,
        winter: perfume.winter,
        spring: perfume.spring,
        summer: perfume.summer,
        autumn: perfume.autumn,
        longevity: perfume.longevity,
        sillage: perfume.sillage,
        accords: perfume.accords,
      }
    : { name: record.name, brand: record.brand };
}





/** Scroll driven word reveal. Instant full contrast under reduced motion. */
function useScrollReveal(wordCount: number) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setProgress(1);
      return;
    }
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const p = Math.max(0, Math.min(1, (vh * 0.88 - rect.top) / Math.max(1, vh * 0.55)));
      setProgress(p);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [wordCount]);
  return { ref, progress };
}


function VaporCanvas({ weather }: { weather: Weather | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const apparent = weather?.apparentTemperatureC ?? 24;
    const paletteKey =
      apparent >= 27 ? 'hot' : apparent <= 12 ? 'cold' : weather && weather.humidityPercent >= 80 ? 'evening' : 'amber';
    const palettes: Record<string, string[]> = {
      hot: ['127,196,201', '158,180,232', '148,210,220'],
      cold: ['168,196,232', '201,214,232', '158,180,232'],
      evening: ['201,138,75', '232,184,75', '180,120,70'],
      amber: ['199,168,106', '138,122,92', '158,180,232'],
    };
    const colors = palettes[paletteKey];
    let w = 0;
    let h = 0;
    const resize = () => {
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    interface Blob { x: number; y: number; r: number; vx: number; vy: number; depth: number; ci: number; phase: number }
    const blobs: Blob[] = Array.from({ length: 14 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      r: 90 + Math.random() * 220,
      vx: (Math.random() - 0.5) * 0.00016,
      vy: (Math.random() - 0.5) * 0.00012,
      depth: 8 + Math.random() * 30,
      ci: i % colors.length,
      phase: Math.random() * Math.PI * 2,
    }));
    const shimmers: { x: number; y: number; r: number; phase: number; vx: number }[] = [];
    let px = 0;
    let py = 0;
    let tx = 0;
    let ty = 0;
    const onPointer = (e: PointerEvent) => {
      tx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      ty = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
    };
    window.addEventListener('pointermove', onPointer, { passive: true });

    let raf = 0;
    let last = performance.now();
    const draw = (ts: number) => {
      const dt = Math.min(50, ts - last);
      last = ts;
      px += (tx - px) * 0.04;
      py += (ty - py) * 0.04;
      ctx.clearRect(0, 0, w, h);
      for (const b of blobs) {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if (b.x < -0.25) b.x = 1.25;
        if (b.x > 1.25) b.x = -0.25;
        if (b.y < -0.25) b.y = 1.25;
        if (b.y > 1.25) b.y = -0.25;
        const cx = b.x * w + px * b.depth;
        const cy = b.y * h + py * b.depth;
        const pulse = 1 + 0.08 * Math.sin(ts / 2600 + b.phase);
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, b.r * pulse);
        grad.addColorStop(0, `rgba(${colors[b.ci]},0.10)`);
        grad.addColorStop(1, `rgba(${colors[b.ci]},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, b.r * pulse, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const s of shimmers) {
        s.x += s.vx * dt;
        if (s.x < -0.1) s.x = 1.1;
        if (s.x > 1.1) s.x = -0.1;
        const sx = s.x * w + px * 14;
        const sy = s.y * h + py * 14;
        const a = 0.05 + 0.09 * (0.5 + 0.5 * Math.sin(ts / 750 + s.phase));
        const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, s.r);
        grad.addColorStop(0, `rgba(255,244,214,${a})`);
        grad.addColorStop(1, 'rgba(255,244,214,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    const loop = (ts: number) => {
      draw(ts);
      if (!document.hidden) raf = requestAnimationFrame(loop);
      else raf = requestAnimationFrame(loop);
    };
    if (reduced) {
      draw(performance.now());
    } else {
      raf = requestAnimationFrame(loop);
    }
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointer);
    };
  }, [weather]);
  return <canvas ref={ref} className="pointer-events-none fixed inset-0 z-0" aria-hidden="true" />;
}

export default function App() {
  // Dark only luxury mode: obsidian canvas + full bleed perfume mist, always.
  useEffect(() => {
    document.documentElement.dataset.theme = 'dark';
  }, []);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvasRef.current) atomizer.attach(canvasRef.current);
    return () => atomizer.detach();
  }, []);

  const [catalogueReady, setCatalogueReady] = useState(false);
  const [catalogueError, setCatalogueError] = useState<string | null>(null);
  const [rowCount, setRowCount] = useState(140228);
  const [retryNonce, setRetryNonce] = useState(0);

  /** Retry Catalogue Load: restart worker, purge perfumes.db.v2 cache, re-init. */
  const retryCatalogue = useCallback(async () => {
    setCatalogueReady(false);
    setCatalogueError(null);
    setRetryNonce((n) => n + 1);
    try {
      const info = await retryCatalogueLoad();
      setRowCount(info.rowCount);
      setCatalogueReady(true);
    } catch (e) {
      setCatalogueError(e instanceof Error ? e.message : String(e));
      setCatalogueReady(false);
    }
  }, []);

  const [weather, setWeather] = useState<Weather | null>(null);
  const [cityLabel, setCityLabel] = useState('Dhaka');
  const [coords, setCoords] = useState({ latitude: DHAKA.latitude, longitude: DHAKA.longitude });
  const [locSource, setLocSource] = useState<'gps' | 'manual' | 'fallback'>('fallback');
  const [geoPermission, setGeoPermission] = useState<string>('unknown');
  const [gpsError, setGpsError] = useState<'denied' | 'unavailable' | 'timeout' | null>(null);
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const [weatherBusy, setWeatherBusy] = useState(false);
  const [occasion, setOccasion] = useState<OccasionId>('ALL');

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

  const [view, setView] = useState<View>('studio');
  const [detail, setDetail] = useState<DetailState>(null);
  const [showCustom, setShowCustom] = useState(false);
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

  const savePlace = useCallback((label: string, lat: number, lon: number, source: 'gps' | 'manual' | 'fallback') => {
    setCityLabel(label);
    setCoords({ latitude: lat, longitude: lon });
    setLocSource(source);
    try {
      localStorage.setItem('fw.place.v1', JSON.stringify({ label, lat, lon, gps: source === 'gps', source }));
    } catch {
      /* ignore */
    }
  }, []);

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

    let rawSaved: string | null = null;
    try {
      rawSaved = localStorage.getItem('fw.place.v1');
    } catch {
      /* ignore */
    }
    const saved = parseSavedPlace(rawSaved);
    if (saved) {
      savePlace(saved.label, saved.latitude, saved.longitude, saved.source);
      void fetchWeatherForCoords(saved.latitude, saved.longitude)
        .then(setWeather)
        .catch(() => undefined);
    } else {
      void fetchWeatherForCoords(DHAKA.latitude, DHAKA.longitude)
        .then(setWeather)
        .catch(() => undefined);
    }
  }, [reloadWardrobe, reloadWearFeedback, savePlace]);

  // Track the browser geolocation permission without ever prompting on load.
  useEffect(() => {
    if (!navigator.permissions?.query) {
      setGeoPermission('unsupported');
      return;
    }
    let status: PermissionStatus | null = null;
    let cancelled = false;
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((s) => {
        if (cancelled) return;
        status = s;
        setGeoPermission(s.state);
        s.onchange = () => setGeoPermission(s.state);
      })
      .catch(() => {
        if (!cancelled) setGeoPermission('unsupported');
      });
    return () => {
      cancelled = true;
      if (status) status.onchange = null;
    };
  }, []);

  // Permission already granted + previously GPS based: quietly refresh real position.
  useEffect(() => {
    if (geoPermission !== 'granted' || locSource !== 'gps') return;
    let cancelled = false;
    void getCurrentWeather()
      .then(async (w) => {
        if (cancelled) return;
        setWeather(w);
        const city = await reverseGeocodeCity(w.latitude, w.longitude);
        if (!cancelled) savePlace(city ?? 'Current Location', w.latitude, w.longitude, 'gps');
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // once per grant transition
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geoPermission]);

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

  // The weather card always reflects real live weather (no synthetic climates).
  const effectiveWeather = weather;
  const effectiveCondition = effectiveWeather ? weatherCodeLabel(effectiveWeather.weatherCode) : '';

  const scored: Scored[] = useMemo(() => {
    const items = wardrobe.map((record) => {
      const perfume = record.perfumeId > 0 ? (perfumeCache[record.perfumeId] ?? null) : null;
      const terms = (perfume ? perfume.accords : parseWeighted(record.customAccords))
        .slice(0, 4)
        .map((a) => a.name.toLowerCase());
      const like = feedbackLikeOf(record, perfume);
      const bias = effectiveWeather
        ? bottleBias(wearFeedback, like, effectiveWeather.apparentTemperatureC, effectiveWeather.humidityPercent)
        : 0;
      const breakdown = effectiveWeather
        ? scoreWardrobe(record, perfume, effectiveWeather, new Date(), calibration, bias)
        : null;
      const fit =
        effectiveWeather && breakdown && occasion !== 'ALL'
          ? occasionFit(
              occasion,
              perfume,
              perfume ? perfume.accords : parseWeighted(record.customAccords),
              record.format === 'ATTAR',
              effectiveWeather,
            )
          : null;
      const displayTotal = breakdown ? (fit ? blendedTotal(breakdown.total, fit.fit) : breakdown.total) : null;
      const occasionLabel = fit ? (OCCASIONS.find((o) => o.id === occasion)?.label ?? null) : null;
      const occasionDelta = fit && breakdown && displayTotal !== null ? displayTotal - breakdown.total : 0;
      const wearRating = latestBottleRating(wearFeedback, like);
      return { record, perfume, breakdown, terms, displayTotal, occasionFit: fit, occasionLabel, occasionDelta, wearRating };
    });
    items.sort((a, b) => {
      const ta = a.displayTotal ?? -1;
      const tb = b.displayTotal ?? -1;
      if (tb !== ta) return tb - ta;
      return b.record.addedAt - a.record.addedAt;
    });
    return items;
  }, [wardrobe, perfumeCache, effectiveWeather, calibration, wearFeedback, occasion]);

  const filtered = scored;

  const refreshWeather = useCallback(async () => {
    if (weatherBusy) return;
    setWeatherBusy(true);
    try {
      const w = locSource === 'gps'
        ? await getCurrentWeather({ forceRefresh: true })
        : await fetchWeatherForCoords(coords.latitude, coords.longitude, { forceRefresh: true });
      setWeather(w);
      showToast('Weather updated just now');
    } catch {
      showToast("Couldn't fetch live weather. Check your connection.");
    } finally {
      setWeatherBusy(false);
    }
  }, [weatherBusy, locSource, coords, showToast]);

  const useMyLocation = useCallback(async () => {
    setWeatherBusy(true);
    setGpsError(null);
    try {
      const w = await getCurrentWeather({ forceRefresh: true });
      setWeather(w);
      const city = await reverseGeocodeCity(w.latitude, w.longitude);
      savePlace(city ?? 'Current Location', w.latitude, w.longitude, 'gps');
      setNoticeDismissed(false);
      setShowLocation(false);
      showToast('Weather updated just now');
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      const kind = msg.includes('geolocation-1')
        ? 'denied'
        : msg.includes('geolocation-3')
          ? 'timeout'
          : msg.includes('geolocation-')
            ? 'unavailable'
            : 'unavailable';
      setGpsError(kind);
      setShowLocation(false);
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
        savePlace(city.name, city.latitude, city.longitude, 'manual');
        setGpsError(null);
        setNoticeDismissed(false);
        setShowLocation(false);
        showToast('Weather updated just now');
      } catch {
        showToast("Couldn't fetch weather for that city.");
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

  const openDetailFor = useCallback((s: Scored) => {
    if (s.record.perfumeId > 0) setDetail({ kind: 'catalogue', id: s.record.perfumeId });
    else setDetail({ kind: 'custom', record: s.record });
  }, []);

  const toggleHit = useCallback(
    async (hit: SearchHit) => {
      const existing = wardrobe.find((r) => r.perfumeId === hit.id);
      if (existing?.id) {
        await deleteRecord(existing.id);
      } else {
        await addToWardrobe({
          perfumeId: hit.id, name: hit.name, brand: hit.brand,
          format: 'SPRAY', concentration: 'EDP', sizeMl: null,
          customAccords: '', primarySeason: 'ALL_SEASON', addedAt: Date.now(),
        });
        await reloadWardrobe();
        showToast('Added to your wardrobe');
      }
    },
    [wardrobe, deleteRecord, reloadWardrobe, showToast],
  );

  const onBottleFeedback = useCallback(
    async (s: Scored, rating: 1 | -1) => {
      const action = await toggleBottleFeedback(feedbackLikeOf(s.record, s.perfume), rating, effectiveWeather);
      await reloadWearFeedback();
      showToast(
        action === 'removed'
          ? 'Feedback cleared.'
          : rating > 0
            ? 'Logged. Similar weather gets a boost.'
            : 'Logged. Similar weather gets tempered.',
      );
    },
    [effectiveWeather, reloadWearFeedback, showToast],
  );

  const navItems: { id: View; label: string }[] = [
    { id: 'studio', label: 'Studio' },
    { id: 'catalogue', label: 'Catalogue' },
    { id: 'wardrobe', label: 'Wardrobe' },
    { id: 'lab', label: 'Lab' },
    { id: 'about', label: 'About' },
  ];

  // Directional view transitions + sliding nav indicator geometry.
  const viewIdx = (v: View) => navItems.findIndex((n) => n.id === v);
  const [dirX, setDirX] = useState('0px');
  const goView = useCallback(
    (v: View) => {
      setDirX(viewIdx(v) >= viewIdx(view) ? '28px' : '-28px');
      setView(v);
    },
    [view],
  );
  const navRefs = useRef(new Map<View, HTMLButtonElement>());
  const navBoxRef = useRef<HTMLElement>(null);
  const [pillGeom, setPillGeom] = useState<{ x: number; w: number }>({ x: 0, w: 0 });
  useEffect(() => {
    const measure = () => {
      const btn = navRefs.current.get(view);
      const box = navBoxRef.current;
      if (btn && box) {
        const br = btn.getBoundingClientRect();
        const nr = box.getBoundingClientRect();
        setPillGeom({ x: br.left - nr.left, w: br.width });
      }
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [view]);

  // Ambient hero video gates: dark theme, motion allowed, data saver off.
  const [motionOk] = useState(
    () =>
      typeof window !== 'undefined' &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
      !((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData ?? false),
  );
  const [videoOk, setVideoOk] = useState(true);
  const showHeroVideo = motionOk && videoOk;

  // Bring the guidance banner into clear view when a GPS attempt fails.
  useEffect(() => {
    if (!gpsError) return;
    document.querySelector('[role="alert"]')?.scrollIntoView({
      behavior: motionOk ? 'smooth' : 'auto',
      block: 'center',
    });
  }, [gpsError, motionOk]);

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-[70]" aria-hidden="true" />
      <VaporCanvas weather={weather} />
      {showHeroVideo && view === 'studio' && (
        <>
          <video
            src="/media/hero-perfume.mp4"
            autoPlay
            loop
            muted
            playsInline
            preload="metadata"
            onError={() => setVideoOk(false)}
            aria-hidden="true"
            className="hero-video-mask pointer-events-none fixed inset-0 z-0 h-full w-full object-cover opacity-70 mix-blend-screen"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-x-0 bottom-0 z-0 h-80 bg-gradient-to-t from-black/70 to-transparent"
          />
        </>
      )}

      {/* floating translucent pill header */}
      <header className="fixed inset-x-0 top-3 z-40 mx-auto w-full max-w-5xl px-3 sm:top-4">
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1 rounded-full border border-line bg-[var(--glass)] p-1.5 shadow-[var(--shadow)] backdrop-blur-xl">
          <span className="col-start-1 hidden shrink-0 justify-self-start pl-3 text-[14px] font-semibold tracking-tight md:block">FragWeather</span>
          <nav ref={navBoxRef} className="relative col-start-2 mx-auto flex w-max min-w-0 items-center justify-self-center gap-0.5" aria-label="Primary">
            {pillGeom.w > 0 && (
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 rounded-full bg-accent transition-transform duration-300 ease-studio"
                style={{
                  width: pillGeom.w,
                  transform: `translateX(${pillGeom.x}px)`,
                  transitionProperty: 'transform, width',
                }}
              />
            )}
            {navItems.map((n) => (
              <button
                key={n.id}
                ref={(el) => {
                  if (el) navRefs.current.set(n.id, el);
                  else navRefs.current.delete(n.id);
                }}
                onClick={() => goView(n.id)}
                aria-current={view === n.id ? 'page' : undefined}
                className={`relative z-10 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[12px] font-medium transition-colors duration-300 ease-studio active:scale-[0.98] sm:px-4 sm:text-[13px] ${
                  view === n.id ? 'text-canvas' : 'text-sub hover:text-ink'
                }`}
              >
                {n.label}
              </button>
            ))}
          </nav>
          <div className="col-start-3 flex items-center justify-self-end gap-1.5">
          {effectiveWeather && (
            <span className="tnum hidden shrink-0 items-center gap-1.5 rounded-full border border-line bg-panel px-3 py-1.5 text-[12px] font-medium text-ink md:flex">
              {Math.round(effectiveWeather.apparentTemperatureC)}° · {effectiveWeather.humidityPercent}%
            </span>
          )}
          </div>
        </div>
      </header>

      <main className="relative z-[1] mx-auto w-full max-w-6xl px-4 pb-16 pt-24 sm:px-6 sm:pt-28">
        <div key={view} className="view-slide" style={{ '--dir-x': dirX } as React.CSSProperties}>
        {view === 'studio' && (
          <StudioView
            weather={effectiveWeather}
            condition={effectiveCondition}
            cityLabel={cityLabel}
            occasion={occasion}
            setOccasion={setOccasion}
            featured={filtered[0] ?? null}
            preview={filtered.slice(1, 4)}
            wardrobeEmpty={wardrobe.length === 0}
            calibration={calibration}
            onOpenDetail={openDetailFor}
            onFeedback={(s, r) => void onBottleFeedback(s, r)}
            onOpenLocation={() => setShowLocation(true)}
            onRefresh={() => void refreshWeather()}
            weatherBusy={weatherBusy}
            locSource={locSource}
            gpsError={gpsError}
            noticeDismissed={noticeDismissed}
            onDismissNotice={() => setNoticeDismissed(true)}
            onUseGps={() => void useMyLocation()}
            onGoWardrobe={() => goView('wardrobe')}
            onGoCatalogue={() => goView('catalogue')}
            onRibbonPick={async (name: string, x: number, y: number) => {
              atomizer.spray({ x, y, angle: -Math.PI / 2, count: 70, colors: paletteForAccords([name]) });
              const hits = await searchCatalogue(name.split(' ')[0] ?? name, 8).catch(() => []);
              const core = name.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
              const hit = hits.find((h) => h.name.toLowerCase().includes(core)) ?? hits[0];
              if (hit) setDetail({ kind: 'catalogue', id: hit.id });
            }}
          />
        )}
        {view === 'catalogue' && (
          <Suspense fallback={<ViewFallback />}>
          <CatalogueView
            ready={catalogueReady}
            error={catalogueError}
            rowCount={rowCount}
            weather={effectiveWeather}
            calibration={calibration}
            occasion={occasion}
            wardrobe={wardrobe}
            retryNonce={retryNonce}
            onRetryCatalogue={() => void retryCatalogue()}
            onOpenPerfume={(id) => setDetail({ kind: 'catalogue', id })}
            onToggleWardrobe={(hit) => void toggleHit(hit)}
          />
          </Suspense>
        )}
        {view === 'wardrobe' && (
          <WardrobeView
            weather={effectiveWeather}
            featured={filtered[0] ?? null}
            rest={filtered.slice(1)}
            rankedCount={filtered.length}
            wardrobeEmpty={wardrobe.length === 0}
            calibration={calibration}
            onOpenDetail={openDetailFor}
            onDelete={deleteRecord}
            onAddCustom={() => setShowCustom(true)}
            onFeedback={(s, r) => void onBottleFeedback(s, r)}
            onBrowse={() => goView('catalogue')}
          />
        )}
        {view === 'lab' && (
          <Suspense fallback={<ViewFallback />}>
          <LabTab
            ready={catalogueReady}
            weather={effectiveWeather}
            wardrobe={wardrobe}
            perfumeCache={perfumeCache}
            calibration={calibration}
            wearFeedback={wearFeedback}
            onWearFeedbackChange={reloadWearFeedback}
            notify={showToast}
          />
          </Suspense>
        )}
        {view === 'about' && (
          <Suspense fallback={<ViewFallback />}>
          <AboutView
            wardrobeCount={wardrobe.length}
            wearCount={wearFeedback.length}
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
          </Suspense>
        )}
        </div>
      </main>

      {toast && (
        <div
          key={toast.key}
          className="pointer-events-none fixed inset-x-0 bottom-24 z-50 mx-auto w-fit max-w-[86%] rounded-full border border-line bg-ink px-4 py-2.5 text-center text-[13px] font-medium text-canvas shadow-xl"
        >
          {toast.msg}
        </div>
      )}

      {detail && (
        <Suspense fallback={null}>
        <DetailSheet
          detail={detail}
          weather={effectiveWeather}
          wardrobe={wardrobe}
          calibration={calibration}
          occasion={occasion}
          onOccasionChange={setOccasion}
          wearFeedback={wearFeedback}
          onClose={() => setDetail(null)}
          onWardrobeChanged={async () => {
            await reloadWardrobe();
          }}
          notify={showToast}
        />
        </Suspense>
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
      {showLocation && (
        <LocationSheet
          busy={weatherBusy}
          onClose={() => setShowLocation(false)}
          onUseGps={() => void useMyLocation()}
          onPick={(c) => void pickCity(c)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// STUDIO (hero + sandbox + scroll reveal + featured)
// ---------------------------------------------------------------------------

const REVEAL_TEXT =
  'Every morning the air changes. Your wardrobe answers with a ranking tuned to RealFeel, humidity and wind, so the bottle you reach for fits the day in front of you.';

function RevealTagline() {
  const words = REVEAL_TEXT.split(' ');
  const { ref, progress } = useScrollReveal(words.length);
  return (
    <section className="mx-auto max-w-[680px] px-2 py-24 sm:py-32">
      <p ref={ref} aria-label={REVEAL_TEXT} className="text-center text-[26px] font-medium leading-snug tracking-tight sm:text-[34px]">
        {words.map((w, i) => {
          const local = Math.max(0, Math.min(1, progress * words.length - i));
          return (
            <span key={i} style={{ opacity: 0.3 + 0.7 * local }} className="transition-opacity duration-100">
              {w}{' '}
            </span>
          );
        })}
      </p>
    </section>
  );
}

function SandboxCard(props: {
  occasion: OccasionId;
  setOccasion: (o: OccasionId) => void;
  weather: Weather | null;
  condition: string;
  cityLabel: string;
  locSource: 'gps' | 'manual' | 'fallback';
  gpsError: 'denied' | 'unavailable' | 'timeout' | null;
  noticeDismissed: boolean;
  onDismissNotice: () => void;
  onUseGps: () => void;
  onOpenLocation: () => void;
  onRefresh: () => void;
  weatherBusy: boolean;
}) {
  const w = props.weather;
  return (
    <section className="rounded-outer border border-line bg-panel p-5 shadow-[var(--shadow)]" aria-label="Weather and occasion">
      <div className="flex items-center justify-between gap-2">
        <p className="tnum text-[11px] font-semibold uppercase tracking-[0.18em] text-sub">
          {props.locSource === 'fallback' ? 'Default city · Dhaka' : `Live · ${props.cityLabel}`}
        </p>
        <button
          onClick={props.onOpenLocation}
          className="flex items-center gap-1 rounded-full border border-line bg-overlay px-2.5 py-1 text-[11px] font-semibold text-sub transition hover:text-ink active:scale-[0.98]"
        >
          <IconPin /> {props.cityLabel}
        </button>
      </div>

      {w ? (
        <div className="view-slide">
          <div className="mt-4 flex items-end gap-3">
            <span className="tnum text-[64px] font-light leading-none tracking-[-3px]">
              {Math.round(w.apparentTemperatureC)}°
            </span>
            <div className="pb-1.5">
              <p className="text-[15px] font-medium">{props.condition}</p>
              <p className="tnum text-[12px] text-sub">
                Air {Math.round(w.temperatureC)}° · Feels {Math.round(w.apparentTemperatureC)}°
              </p>
            </div>
          </div>
          <div className="tnum mt-4 grid grid-cols-3 gap-2 text-center">
            {[
              ['RealFeel', `${Math.round(w.apparentTemperatureC)}°`],
              ['Humidity', `${w.humidityPercent}%`],
              ['Wind', `${Math.round(w.windSpeedKmh)} km/h`],
            ].map(([k, v]) => (
              <div key={k} className="rounded-chip border border-line bg-raised px-2 py-3">
                <div className="text-[17px] font-semibold">{v}</div>
                <div className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-sub">{k}</div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="mt-4">
          <div className="h-16 w-40 animate-pulse rounded-chip bg-overlay" />
          <div className="mt-3 grid grid-cols-3 gap-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-chip bg-overlay" />
            ))}
          </div>
        </div>
      )}

      {props.locSource === 'fallback' && !props.noticeDismissed && !props.gpsError && (
        <div
          role="status"
          className="view-slide mt-4 flex flex-wrap items-center gap-2 rounded-card border border-line bg-raised px-3.5 py-3"
        >
          <span className="tnum min-w-0 basis-full text-[12px] font-medium text-sub sm:basis-auto sm:flex-1">
            Showing default Dhaka weather
          </span>
          <button
            onClick={props.onUseGps}
            disabled={props.weatherBusy}
            className="rounded-full bg-accent px-3.5 py-2 text-[12px] font-semibold text-canvas transition duration-300 ease-studio active:scale-[0.98] disabled:opacity-50"
          >
            Use my location
          </button>
          <button
            onClick={props.onOpenLocation}
            className="rounded-full border border-line bg-panel px-3.5 py-2 text-[12px] font-semibold text-ink transition duration-300 ease-studio hover:border-accent/50 active:scale-[0.98]"
          >
            Search city
          </button>
          <button
            onClick={props.onDismissNotice}
            aria-label="Dismiss location notice"
            className="rounded-full p-1.5 text-sub transition hover:text-ink active:scale-[0.98]"
          >
            <IconX />
          </button>
        </div>
      )}

      {props.gpsError && (
        <div
          role="alert"
          className="view-slide mt-4 flex flex-wrap items-center gap-2 rounded-card border border-line bg-raised px-3.5 py-3"
        >
          <span className="min-w-0 basis-full text-[12px] leading-relaxed text-sub sm:basis-auto sm:flex-1">
            {props.gpsError === 'timeout'
              ? 'Location timed out. Tap Retry or pick your city manually.'
              : 'Device or browser location is off. Turn on Location in your browser address bar or device settings and tap Retry, or pick your city manually.'}
          </span>
          <button
            onClick={props.onUseGps}
            disabled={props.weatherBusy}
            className="rounded-full bg-accent px-3.5 py-2 text-[12px] font-semibold text-canvas transition duration-300 ease-studio active:scale-[0.98] disabled:opacity-50"
          >
            Retry
          </button>
          <button
            onClick={props.onOpenLocation}
            className="rounded-full border border-line bg-panel px-3.5 py-2 text-[12px] font-semibold text-ink transition duration-300 ease-studio hover:border-accent/50 active:scale-[0.98]"
          >
            Search city
          </button>
        </div>
      )}

      <div className="mt-5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-sub">Occasion</p>
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Occasion">
          {OCCASIONS.map((o) => (
            <button
              key={o.id}
              onClick={() => props.setOccasion(o.id)}
              aria-pressed={props.occasion === o.id}
              className={`rounded-full border px-3.5 py-2 text-[12px] font-semibold transition duration-300 ease-studio active:scale-[0.98] ${
                props.occasion === o.id
                  ? 'border-accent bg-accent text-canvas'
                  : 'border-line bg-overlay text-sub hover:text-ink'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
          <button
            onClick={props.onRefresh}
            disabled={props.weatherBusy}
            aria-label="Refresh live weather"
            className="ml-auto flex items-center gap-1.5 rounded-full border border-line bg-overlay px-3 py-2 text-[12px] font-semibold text-sub transition hover:text-ink active:scale-[0.98] disabled:opacity-50"
          >
            <IconRefresh spinning={props.weatherBusy} /> Refresh
          </button>
        {props.occasion !== 'ALL' && (
          <p className="mt-3 text-[11px] leading-relaxed text-sub">
            Occasion fit blends with weather suitability (70 / 30) and re-ranks your shelf instantly.
          </p>
        )}
      </div>
    </section>
  );
}

const RIBBON_BOTTLES = [
  { name: 'Hawas Ice', brand: 'Rasasi' },
  { name: 'Liquid Brun', brand: 'Paris Corner' },
  { name: "Supremacy Collector's Edition", brand: 'Afnan' },
  { name: 'Khamrah', brand: 'Lattafa' },
  { name: 'Club de Nuit Intense Man', brand: 'Armaf' },
  { name: 'Baccarat Rouge 540', brand: 'Maison Francis Kurkdjian' },
  { name: 'Surrati Musk Al Tahara', brand: 'Surrati' },
];

/** Infinite signature ribbon: pauses on hover, click sprays mist and opens the bottle. */
function SignatureRibbon({ onPick }: { onPick: (name: string, x: number, y: number) => void }) {
  const doubled = [...RIBBON_BOTTLES, ...RIBBON_BOTTLES];
  return (
    <section aria-label="Community signature bottles" className="mt-16">
      <p className="tnum text-center text-[11px] font-semibold uppercase tracking-[0.18em] text-sub">
        Community calibrated signatures
      </p>
      <div className="marquee mt-3 overflow-hidden rounded-full border border-line bg-panel/70 backdrop-blur [mask-image:linear-gradient(to_right,transparent,black_10%,black_90%,transparent)]">
        <div className="marquee-track flex w-max items-center py-2.5">
          {doubled.map((b, i) => (
            <span key={`${b.name}-${i}`} className="flex items-center px-1.5">
              <button
                onClick={(e) => onPick(b.name, e.clientX, e.clientY)}
                className="whitespace-nowrap rounded-full border border-line bg-raised px-4 py-2 text-[13px] transition duration-300 ease-studio hover:border-accent/50 active:scale-[0.98]"
              >
                <span className="font-semibold">{b.name}</span>{' '}
                <span className="text-sub">· {b.brand}</span>
              </button>
              <span aria-hidden="true" className="pl-3 text-accent">✦</span>
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

function StudioView(props: {
  weather: Weather | null;
  condition: string;
  cityLabel: string;
  locSource: 'gps' | 'manual' | 'fallback';
  gpsError: 'denied' | 'unavailable' | 'timeout' | null;
  noticeDismissed: boolean;
  onDismissNotice: () => void;
  onUseGps: () => void;
  occasion: OccasionId;
  setOccasion: (o: OccasionId) => void;
  featured: Scored | null;
  preview: Scored[];
  wardrobeEmpty: boolean;
  calibration: CommunityCalibration | null;
  onOpenDetail: (s: Scored) => void;
  onFeedback: (s: Scored, rating: 1 | -1) => void;
  onOpenLocation: () => void;
  onRefresh: () => void;
  weatherBusy: boolean;
  onGoWardrobe: () => void;
  onGoCatalogue: () => void;
  onRibbonPick: (name: string, x: number, y: number) => void;
}) {
  const notes = props.weather ? recommendedNotes(props.weather) : [];
  return (
    <div>
      <section className="relative">
        {/* Readability scrim: keeps hero copy crisp over the bright mist video. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 92% 98% at 18% 45%, rgba(0,0,0,0.74) 0%, rgba(0,0,0,0.54) 52%, rgba(0,0,0,0.18) 72%, rgba(0,0,0,0) 88%), linear-gradient(to right, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0) 62%)',
          }}
        />
        <div className="relative z-10 grid items-start gap-8 lg:grid-cols-2">
        <div className="pt-2 lg:pt-10">
          <p className="tnum text-[11px] font-semibold uppercase tracking-[0.22em] text-accent">
            FragWeather Studio · {seasonLabel()}
          </p>
          <h1 className="text-gradient mt-4 max-w-[680px] text-[44px] font-semibold leading-[1.04] tracking-tight sm:text-[64px]">
            Your weather knows your scent.
          </h1>
          <p className="mt-5 max-w-[680px] text-[17px] leading-relaxed text-sub">
            Live RealFeel physics ranks 140,228 fragrances against the air in front of you, so the
            bottle you reach for fits the day.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-2.5">
            <button
              onClick={props.onGoWardrobe}
              className="rounded-full bg-accent px-6 py-3 text-[14px] font-semibold text-canvas transition duration-300 ease-studio active:scale-[0.98]"
            >
              Open my wardrobe
            </button>
            <button
              onClick={props.onGoCatalogue}
              className="rounded-full border border-line bg-panel px-6 py-3 text-[14px] font-semibold text-ink transition duration-300 ease-studio hover:border-accent/50 active:scale-[0.98]"
            >
              Browse catalogue
            </button>
          </div>
          {notes.length > 0 && (
            <div className="mt-8">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-sub">Wears well today</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {notes.map((n) => (
                  <Chip key={n}>{n}</Chip>
                ))}
              </div>
            </div>
          )}
        </div>
        <SandboxCard
          occasion={props.occasion}
          setOccasion={props.setOccasion}
          weather={props.weather}
          condition={props.condition}
          cityLabel={props.cityLabel}
          locSource={props.locSource}
          gpsError={props.gpsError}
          noticeDismissed={props.noticeDismissed}
          onDismissNotice={props.onDismissNotice}
          onUseGps={props.onUseGps}
          onOpenLocation={props.onOpenLocation}
          onRefresh={props.onRefresh}
          weatherBusy={props.weatherBusy}
        />
        </div>
      </section>

      <SignatureRibbon onPick={props.onRibbonPick} />

      <RevealTagline />

      <section>
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="tnum text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">Todays ranking</p>
            <h2 className="mt-1.5 text-[26px] font-semibold tracking-tight">Best match and todays shelf</h2>
          </div>
          <button
            onClick={props.onGoWardrobe}
            className="shrink-0 rounded-full border border-line bg-panel px-4 py-2 text-[12px] font-semibold text-sub transition hover:text-ink active:scale-[0.98]"
          >
            Full wardrobe
          </button>
        </div>

        {props.wardrobeEmpty ? (
          <div className="mt-4 rounded-outer border border-line bg-panel p-8 text-center">
            <p className="text-[18px] font-semibold">No bottles yet</p>
            <p className="mx-auto mt-2 max-w-[420px] text-[14px] leading-relaxed text-sub">
              Add sprays or attars from the catalogue and they will be ranked daily against live weather.
            </p>
            <button
              onClick={props.onGoCatalogue}
              className="mt-5 rounded-full bg-accent px-6 py-3 text-[14px] font-semibold text-canvas active:scale-[0.98]"
            >
              Browse catalogue
            </button>
          </div>
        ) : props.featured ? (
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <div className="md:col-span-2">
              <FeaturedCard
                item={props.featured}
                weather={props.weather}
                calibration={props.calibration}
                onOpen={() => props.onOpenDetail(props.featured!)}
                onFeedback={(r) => props.onFeedback(props.featured!, r)}
              />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
              {props.preview.map((s, i) => (
                <RankedCard key={s.record.id ?? i} rank={i + 2} item={s} weather={props.weather} onOpen={() => props.onOpenDetail(s)} />
              ))}
            </div>
          </div>
        ) : (
          <p className="mt-4 rounded-card border border-line bg-panel p-6 text-center text-[14px] text-sub">
            Scores appear once live weather loads.
          </p>
        )}
      </section>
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
  const [showEvolution, setShowEvolution] = useState(false);
  const { record, breakdown, perfume, displayTotal } = item;
  const badge = calibration?.badgeFor(identityOf(record, perfume)) ?? null;
  const accordNames = (perfume ? perfume.accords : parseWeighted(record.customAccords)).map((a) => a.name);
  return (
    <article className="lift-card glow-card h-full w-full min-w-0 max-w-full rounded-outer border border-line bg-panel p-6 shadow-[var(--shadow)]" onPointerMove={trackGlow}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="tnum text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
            Best Match · {displayTotal !== null ? `${displayTotal}%` : '—'}
          </p>
          <h3 className="mt-2 truncate text-[28px] font-semibold leading-tight tracking-tight">{record.name}</h3>
          <p className="truncate text-[14px] text-sub">
            {record.brand || 'Custom scent'} · {record.format === 'ATTAR' ? 'Attar / Oil' : 'Spray'} · {record.concentration}
          </p>
          {(badge || item.occasionLabel) && (
            <span className="mt-3 flex flex-wrap gap-1.5">
              {badge && (
                <span className="inline-block rounded-full bg-accent px-2.5 py-1 text-[11px] font-semibold text-canvas">
                  {badge}
                </span>
              )}
              {item.occasionLabel && (
                <span className="tnum inline-block rounded-full border border-line bg-panel px-2.5 py-1 text-[11px] font-semibold text-sub">
                  {item.occasionLabel} {formatDelta(item.occasionDelta)}
                </span>
              )}
            </span>
          )}
          {weather && (
            <p className="tnum mt-3 text-[13px] font-medium text-ink/75">
              RealFeel {Math.round(weather.apparentTemperatureC)}° · {weather.humidityPercent}% humidity ·{' '}
              {Math.round(weather.windSpeedKmh)} km/h wind
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button
              onClick={onOpen}
              className="rounded-full bg-accent px-5 py-2.5 text-[14px] font-semibold text-canvas transition duration-300 ease-studio active:scale-[0.98]"
            >
              View Notes
            </button>
            <div onClick={() => setShowEvolution((v) => !v)}>
              <TestSprayButton accordNames={accordNames} />
            </div>
          </div>
          {showEvolution && perfume && weather && (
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
              format={record.format as 'SPRAY' | 'ATTAR'}
              concentration={record.concentration}
            />
          )}
        </div>
        <ScoreRing value={displayTotal} size={112} />
      </div>
      <WearFeedbackPills key={record.id ?? record.name} selected={item.wearRating} onFeedback={onFeedback} />
    </article>
  );
}

function RankedCard({
  rank,
  item,
  onOpen,
  onDelete,
  weather,
  wide = false,
}: {
  rank: number;
  item: Scored;
  onOpen: () => void;
  onDelete?: () => void;
  weather: Weather | null;
  wide?: boolean;
}) {
  const [showEvolution, setShowEvolution] = useState(false);
  const { record, breakdown, perfume, displayTotal, occasionLabel } = item;
  const accords = perfume ? perfume.accords : parseWeighted(record.customAccords);
  const top = accords[0];
  return (
    <article
      onClick={onOpen}
      onPointerMove={trackGlow}
      className={`lift-card glow-card w-full min-w-0 max-w-full cursor-pointer rounded-card border border-line bg-panel p-4 hover:border-accent/40 ${wide ? 'sm:col-span-2' : ''}`}
    >
      <div className="flex items-center gap-3">
        <div className="tnum w-7 shrink-0 text-center text-[13px] font-semibold text-sub">#{rank}</div>
        <Monogram text={record.brand || record.name} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[16px] font-semibold">{record.name}</div>
          <div className="truncate text-[12px] text-sub">
            {record.brand || 'Custom'} · {record.format === 'ATTAR' ? 'Attar/Oil' : 'Spray'} · {record.concentration}
            {top ? ` · ${cap(top.name)}` : ''}
          </div>
        </div>
        {displayTotal !== null && (
          <span className="tnum shrink-0 rounded-full bg-accent px-2.5 py-1 text-[12px] font-semibold text-canvas">
            {displayTotal}%
          </span>
        )}
        {occasionLabel && (
          <span className="tnum shrink-0 rounded-full border border-line bg-panel px-2 py-1 text-[10px] font-semibold text-sub">
            {occasionLabel} {formatDelta(item.occasionDelta)}
          </span>
        )}
        {onDelete && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            aria-label={`Remove ${record.name}`}
            className="shrink-0 rounded-full border border-line bg-overlay p-2 text-sub transition hover:text-ink active:scale-[0.98]"
          >
            <IconTrash />
          </button>
        )}
      </div>
      {top && (
        <div className="mt-3 pl-10 pr-1">
          <p className="text-[11px] font-medium text-sub">{subLabelForCard(item.occasionLabel, item.occasionDelta)}</p>
          <div
            role="progressbar"
            aria-label="Suitability"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={displayTotal ?? 0}
            className="mt-1 h-1.5 overflow-hidden rounded-full bg-overlay"
          >
            <div
              className="h-full rounded-full bg-accent"
              style={{
                width: `${displayTotal ?? 0}%`,
                transition: 'width 280ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            />
          </div>
        </div>
      )}
      <div
        className="mt-2 pl-10 pr-1"
        onClick={(e) => {
          e.stopPropagation();
          setShowEvolution((v) => !v);
        }}
      >
        <TestSprayButton accordNames={accords.map((a) => a.name)} />
      </div>
      {showEvolution && weather && (
        <div className="pl-1" onClick={(e) => e.stopPropagation()}>
          <WearEvolutionCard
            input={
              perfume
                ? {
                    accords: perfume.accords,
                    notesTop: perfume.notesTop,
                    notesBase: perfume.notesBase,
                    longevity: perfume.longevity,
                    sillage: perfume.sillage,
                    day: perfume.day,
                    night: perfume.night,
                    attarCtx: perfume.attarCtx,
                  }
                : {
                    accords,
                    longevity: 0,
                    sillage: 0,
                    day: 0,
                    night: 0,
                    attarCtx: record.format === 'ATTAR',
                  }
            }
            weather={weather}
            format={record.format as 'SPRAY' | 'ATTAR'}
            concentration={record.concentration}
          />
        </div>
      )}
    </article>
  );
}

// ---------------------------------------------------------------------------
// WARDROBE (bento)
// ---------------------------------------------------------------------------

function WardrobeView(props: {
  weather: Weather | null;
  featured: Scored | null;
  rest: Scored[];
  rankedCount: number;
  wardrobeEmpty: boolean;
  calibration: CommunityCalibration | null;
  onOpenDetail: (s: Scored) => void;
  onDelete: (id: number) => void;
  onAddCustom: () => void;
  onFeedback: (s: Scored, rating: 1 | -1) => void;
  onBrowse: () => void;
}) {
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="tnum text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">Your shelf</p>
          <h1 className="mt-1.5 text-[30px] font-semibold tracking-tight">Wardrobe</h1>
          <p className="mt-1 text-[13px] text-sub">
            {props.weather
              ? `Ranked for ${Math.round(props.weather.apparentTemperatureC)}° RealFeel today`
              : 'Ranked once live weather loads'}
          </p>
        </div>
        <button
          onClick={props.onAddCustom}
          className="flex items-center gap-1.5 rounded-full bg-accent px-4 py-2.5 text-[13px] font-semibold text-canvas transition duration-300 ease-studio active:scale-[0.98]"
        >
          <IconPlus /> Custom scent
        </button>
      </div>

      {props.wardrobeEmpty ? (
        <div className="mt-6 rounded-outer border border-line bg-panel p-8 text-center">
          <p className="text-[18px] font-semibold">No bottles yet</p>
          <p className="mx-auto mt-2 max-w-[420px] text-[14px] leading-relaxed text-sub">
            Add sprays or attars from the catalogue and they will be ranked daily against live weather.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button onClick={props.onBrowse} className="rounded-full bg-accent px-5 py-2.5 text-[13px] font-semibold text-canvas active:scale-[0.98]">
              Browse catalogue
            </button>
            <button onClick={props.onAddCustom} className="rounded-full border border-line bg-overlay px-5 py-2.5 text-[13px] font-semibold active:scale-[0.98]">
              + Custom scent
            </button>
          </div>
        </div>
      ) : props.featured === null ? (
        <div className="mt-6 rounded-card border border-line bg-panel p-6 text-center text-[14px] text-sub">
          Scents appear once live weather loads.
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-3">
          <div className="md:col-span-2">
            <FeaturedCard
              item={props.featured}
              weather={props.weather}
              calibration={props.calibration}
              onOpen={() => props.onOpenDetail(props.featured!)}
              onFeedback={(r) => props.onFeedback(props.featured!, r)}
            />
          </div>
          {props.rest.map((s, i) => (
            <RankedCard
              key={s.record.id ?? i}
              rank={i + 2}
              item={s}
              weather={props.weather}
              wide={i % 3 === 2}
              onOpen={() => props.onOpenDetail(s)}
              onDelete={() => s.record.id && props.onDelete(s.record.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// CATALOGUE (search + all)
// ---------------------------------------------------------------------------











function CustomScentSheet({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [format, setFormat] = useState<'SPRAY' | 'ATTAR'>('SPRAY');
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
        // Android custom scents: concentration is forced by format.
        concentration: format === 'ATTAR' ? 'Pure Oil' : 'EDP',
        sizeMl: null,
        customAccords: encodeCustomAccords(selected),
        primarySeason: season,
        addedAt: Date.now(),
      });
      await onSaved();
    } catch {
      setError('Could not save. Please try again.');
      setSaving(false);
    }
  };

  const inputCls =
    'mt-1.5 w-full rounded-chip border border-line bg-raised px-4 py-3 text-[15px] text-ink outline-none focus:border-accent';

  return (
    <Sheet title="Add custom scent" onClose={onClose}>
      <label className="block text-[13px] font-semibold">
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Royal Oud" className={inputCls} maxLength={60} />
      </label>
      <label className="mt-4 block text-[13px] font-semibold">
        Brand <span className="font-normal text-sub">(optional)</span>
        <input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="e.g. Test Lab" className={inputCls} maxLength={40} />
      </label>

      <SectionTitle>Type</SectionTitle>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {(['SPRAY', 'ATTAR'] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFormat(f)}
            className={`rounded-chip border px-3 py-2.5 text-[13px] font-semibold transition duration-300 ease-studio active:scale-[0.98] ${
              format === f ? 'border-accent bg-raised text-accent' : 'border-line bg-panel text-sub'
            }`}
          >
            {f === 'SPRAY' ? 'Spray' : 'Attar / Oil'}
          </button>
        ))}
      </div>

      <p className="mt-3 text-[12px] text-sub">
        Concentration follows type: {format === 'ATTAR' ? 'Pure Oil' : 'EDP'}.
      </p>

      <SectionTitle>
        Main accords{' '}
        {selected.length > 0 && <span className="normal-case text-accent">· {selected.length} picked</span>}
      </SectionTitle>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {CUSTOM_ACCORDS.map((a) => (
          <button
            key={a}
            onClick={() => toggle(a)}
            aria-pressed={selected.includes(a)}
            className={`rounded-full border px-3 py-1.5 text-[13px] font-medium transition duration-300 ease-studio active:scale-[0.98] ${
              selected.includes(a) ? 'border-accent bg-accent text-canvas' : 'border-line bg-panel text-sub hover:text-ink'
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
            aria-pressed={season === s.id}
            className={`rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition duration-300 ease-studio active:scale-[0.98] ${
              season === s.id ? 'border-accent bg-accent text-canvas' : 'border-line bg-panel text-sub'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {error && <p className="mt-4 text-[13px] font-medium text-red-400">{error}</p>}
      <button
        onClick={() => void save()}
        disabled={saving}
        className="mt-6 w-full rounded-full bg-accent py-3.5 text-[15px] font-semibold text-canvas transition duration-300 ease-studio active:scale-[0.98] disabled:opacity-50"
      >
        {saving ? 'Saving…' : 'Save to wardrobe'}
      </button>
      <p className="mt-3 text-center text-[12px] text-sub">
        Custom scents rank instantly alongside catalogue bottles.
      </p>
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
  const debounced = useDebounced(query, 150);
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
        className="flex w-full items-center justify-center gap-2 rounded-full bg-accent py-3.5 text-[15px] font-semibold text-canvas transition duration-300 ease-studio active:scale-[0.98] disabled:opacity-50"
      >
        <IconPin /> {props.busy ? 'Locating…' : 'Use my location'}
      </button>
      <p className="mt-2 text-center text-[12px] leading-relaxed text-sub">
        Browser geolocation, rounded to about 1 km. Sent only to Open-Meteo to fetch weather.
      </p>

      <SectionTitle>Or search a city</SectionTitle>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="City name…"
        aria-label="Search city"
        className="mt-2 w-full rounded-full border border-line bg-raised px-4 py-3 text-[15px] text-ink outline-none placeholder:text-sub/70 focus:border-accent"
      />
      <div className="mt-3 space-y-2">
        {loading && <p className="py-2 text-center text-[13px] text-sub">Searching…</p>}
        {!loading &&
          results.map((c) => (
            <button
              key={`${c.latitude}-${c.longitude}-${c.label}`}
              onClick={() => props.onPick(c)}
              className="flex w-full items-center gap-3 rounded-chip border border-line bg-panel px-4 py-3 text-left transition hover:border-accent/50 active:scale-[0.98]"
            >
              <span className="text-accent">
                <IconPin />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-semibold">{c.name}</span>
                <span className="block truncate text-[12px] text-sub">{c.label}</span>
              </span>
            </button>
          ))}
        {!loading && debounced.trim().length >= 2 && results.length === 0 && (
          <p className="py-2 text-center text-[13px] text-sub">No cities found for “{debounced.trim()}”.</p>
        )}
      </div>
    </Sheet>
  );
}
