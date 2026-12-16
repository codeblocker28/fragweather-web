import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { atomizer, paletteForAccords } from '../lib/atomizer';
import { parseWeighted, seasonFor } from '../lib/scoring';
import type { WardrobeRecord } from '../lib/dexieDb';
import type { WebPerfume } from '../lib/catalogue';
import { simulateWearEvolution, type WearEvolutionInput } from '../lib/wearEvolution';
import type { Weather } from '../api/weather';
import type { FeedbackPerfume } from '../lib/wearFeedback';
import {
  ArrowClockwise,
  Check,
  DownloadSimple,
  House,
  List,
  MagnifyingGlass,
  MapPin,
  Plus,
  ShieldCheck,
  SprayBottle,
  Stack,
  Star,
  Trash,
  UploadSimple,
  X,
} from '@phosphor-icons/react';

/**
 * Phosphor icon set at a single consistent stroke weight ("regular"),
 * matching the redesign export names used across App.tsx.
 */
const W = 'regular' as const;
export const IconHome = () => <House size={20} weight={W} />;
export const IconSearch = () => <MagnifyingGlass size={20} weight={W} />;
export const IconList = () => <List size={20} weight={W} />;
export const IconLayers = () => <Stack size={20} weight={W} />;
export const IconPin = () => <MapPin size={20} weight={W} />;
export const IconShield = () => <ShieldCheck size={20} weight={W} />;
export const IconTrash = () => <Trash size={18} weight={W} />;
export const IconPlus = () => <Plus size={18} weight={W} />;
export const IconX = () => <X size={18} weight={W} />;
export const IconCheck = () => <Check size={18} weight={W} />;
export const IconDownload = () => <DownloadSimple size={18} weight={W} />;
export const IconUpload = () => <UploadSimple size={18} weight={W} />;
export const IconSpray = () => <SprayBottle size={16} weight={W} />;
export const IconStar = () => <Star size={13} weight="fill" className="shrink-0 text-accent" />;
export function IconRefresh({ spinning = false }: { spinning?: boolean }) {
  return (
    <span className={`inline-flex ${spinning ? 'animate-spin' : ''}`}>
      <ArrowClockwise size={18} weight={W} />
    </span>
  );
}

export const RING_RADIUS = 42;
export const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** SVG stroke-dashoffset for a 0..100 suitability value (0 = full ring). */
export function ringDashoffset(value: number): number {
  const pct = Math.max(0, Math.min(100, value));
  return RING_CIRCUMFERENCE * (1 - pct / 100);
}

/** Circular suitability ring (slate arc, mist track; themed). Number rolls up. */
export function ScoreRing({ value, size = 112 }: { value: number | null; size?: number }) {
  const [display, setDisplay] = useState(value ?? 0);
  const prevRef = useRef(value ?? 0);
  useEffect(() => {
    const from = prevRef.current;
    const to = value ?? 0;
    prevRef.current = to;
    if (from === to || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplay(to);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (ts: number) => {
      const p = Math.min(1, (ts - t0) / 500);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(from + (to - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  const r = RING_RADIUS;
  const c = RING_CIRCUMFERENCE;
  const pct = value === null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--overlay)" strokeWidth="9" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={ringDashoffset(pct)}
          style={{ transition: 'stroke-dashoffset 280ms cubic-bezier(0.22, 1, 0.36, 1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="tnum text-2xl font-semibold leading-none text-ink">
          {value === null ? '—' : display}
        </span>
        <span className="mt-1 text-[9px] font-medium uppercase tracking-[0.18em] text-sub">
          suitability
        </span>
      </div>
    </div>
  );
}

/** Labeled progress bar (accords / breakdown / seasons). Animates width only. */
export function Bar({ label, value, max = 100, suffix }: { label: string; value: number; max?: number; suffix?: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between text-[13px]">
        <span className="text-ink/80">{label}</span>
        <span className="tnum font-medium text-sub">{suffix ?? value}</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-overlay">
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-500 ease-studio"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

/** Brand monogram avatar (catalogue has no imagery). */
export function Monogram({ text, size = 44 }: { text: string; size?: number }) {
  const initials = (text || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-chip border border-line bg-raised font-semibold text-accent"
      style={{ width: size, height: size, fontSize: size * 0.36 }}
      aria-hidden="true"
    >
      {initials || '?'}
    </div>
  );
}

export function Chip({ children, active = false }: { children: ReactNode; active?: boolean }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-medium ${
        active ? 'border-accent bg-accent text-canvas' : 'border-line bg-overlay text-ink/75'
      }`}
    >
      {children}
    </span>
  );
}

export const fmt = (n: number) => n.toLocaleString('en-US');


// --- Shared primitives moved from App.tsx (lazy-split surgery) ---

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const sign = (v: number) => (v > 0 ? `+${v}` : `−${Math.abs(v)}`);

export const seasonLabel = () => cap(seasonFor().toLowerCase());

export function feedbackLikeOf(record: WardrobeRecord, perfume: WebPerfume | null): FeedbackPerfume {
  return perfume
    ? { name: perfume.name, brand: perfume.brand, accords: perfume.accords }
    : { name: record.name, brand: record.brand, accords: parseWeighted(record.customAccords) };
}

/** Pointer tracking hover sheen: sets --mx/--my custom properties on the card. */
export function trackGlow(e: React.PointerEvent<HTMLElement>) {
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  el.style.setProperty('--mx', `${e.clientX - r.left}px`);
  el.style.setProperty('--my', `${e.clientY - r.top}px`);
}

export const PLUME_NOTES = ['Bergamot', 'Amber', 'Vanilla', 'Oud', 'White Musk'];

/** Bottom sheet shell (themed). */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="rise-in fixed inset-0 z-40 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true">
      <button aria-label="Close" className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-t-outer border border-line bg-panel shadow-2xl sm:rounded-outer">
        <div className="flex items-center justify-between px-5 pb-2 pt-4">
          <h2 className="text-lg font-semibold text-ink">{title}</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-full border border-line bg-overlay p-1.5 text-sub transition hover:text-ink"
          >
            <IconX />
          </button>
        </div>
        <div className="overflow-y-auto px-5 pb-6">{children}</div>
      </div>
    </div>
  );
}

/**
 * Test Spray button: tactile nozzle depression + pressurized mist burst +
 * floating scent note chips that rise and dissolve. Reduced motion: the
 * mist engine no-ops and chips render statically faded (CSS kills motion).
 */
export function TestSprayButton({ accordNames, label = 'Test Spray' }: { accordNames: string[]; label?: string }) {
  const [plumes, setPlumes] = useState<{ id: number; x: number; y: number; notes: string[] }[]>([]);
  const fire = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top;
    atomizer.spray({ x: cx, y: cy, angle: -Math.PI / 2, count: 80, colors: paletteForAccords(accordNames) });
    const named = accordNames.slice(0, 3).map((n) => cap(n));
    const notes = named.length > 0 ? named : PLUME_NOTES.slice(0, 3);
    const id = Date.now() + Math.random();
    setPlumes((prev) => [...prev.slice(-2), { id, x: cx, y: cy - 6, notes }]);
    window.setTimeout(() => setPlumes((prev) => prev.filter((p) => p.id !== id)), 1800);
  };
  return (
    <>
      <button
        onClick={fire}
        className="flex items-center gap-1.5 rounded-full border border-line bg-overlay px-3.5 py-2 text-[12px] font-semibold text-ink transition duration-300 ease-studio hover:border-accent/50 active:translate-y-px active:scale-[0.98]"
      >
        <IconSpray /> {label}
      </button>
      {plumes.map((p) => (
        <span key={p.id} className="pointer-events-none fixed z-[80]" style={{ left: p.x, top: p.y }} aria-hidden="true">
          <span className="pulse-ring absolute -left-5 -top-5 h-10 w-10 rounded-full border border-accent/60" />
          {p.notes.map((n, i) => (
            <span
              key={n}
              className="note-plume absolute whitespace-nowrap rounded-full border border-line bg-panel/90 px-2.5 py-1 text-[11px] font-medium text-ink shadow-lg backdrop-blur"
              style={{ left: `${(i - (p.notes.length - 1) / 2) * 52}px`, top: 0, animationDelay: `${i * 110}ms` }}
            >
              {n}
            </span>
          ))}
        </span>
      ))}
    </>
  );
}

/** Toggleable Real Life Wear Profile card revealed by Test Spray. */
export function WearEvolutionCard({
  input,
  weather,
  format,
  concentration,
}: {
  input: WearEvolutionInput;
  weather: Weather;
  format: 'SPRAY' | 'ATTAR';
  concentration: string;
}) {
  const evo = useMemo(
    () => simulateWearEvolution(input, weather, format, concentration),
    [input, weather, format, concentration],
  );
  return (
    <div className="mt-3 rounded-card border border-line bg-raised p-4" aria-live="polite">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-sub">Real Life Wear Profile</p>
      <p className="tnum mt-1 text-[12px] font-medium text-accent">{evo.summary}</p>
      <div className="mt-3 space-y-4">
        {[evo.opening, evo.heart, evo.drydown].map((phase) => (
          <div key={phase.title}>
            <div className="flex items-baseline justify-between gap-2">
              <p className="tnum text-[11px] font-semibold text-ink">
                {phase.title} <span className="font-medium text-sub">· {phase.label}</span>
              </p>
              <span className="tnum text-[11px] font-semibold text-sub">{phase.intensity}%</span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-overlay">
              <div
                className="h-full rounded-full bg-accent"
                style={{ width: `${phase.intensity}%`, transition: 'width 280ms cubic-bezier(0.22, 1, 0.36, 1)' }}
              />
            </div>
            {phase.lines.map((line) => (
              <p key={line} className="mt-1 text-[12px] leading-snug text-sub">
                {line}
              </p>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** "How did it wear?" thumbs row (local only feedback, toggleable). */
export function WearFeedbackPills({
  onFeedback,
  selected,
}: {
  onFeedback: (rating: 1 | -1) => void;
  selected?: 1 | -1 | 0;
}) {
  const [given, setGiven] = useState<0 | 1 | -1>(0);
  const active = selected !== undefined ? selected : given;
  const pick = (r: 1 | -1) => {
    if (selected === undefined) setGiven(given === r ? 0 : r);
    onFeedback(r);
  };
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <span className="text-[12px] font-medium text-sub">How did it wear?</span>
      <button
        onClick={() => pick(1)}
        aria-label="Worked well"
        aria-pressed={active === 1}
        className={`rounded-full border px-3 py-1.5 text-[12px] font-semibold transition active:scale-[0.98] ${
          active === 1 ? 'border-accent bg-accent text-canvas' : 'border-line bg-panel text-ink/75 hover:border-accent/50'
        }`}
      >
        👍 Worked
      </button>
      <button
        onClick={() => pick(-1)}
        aria-label="Too heavy"
        aria-pressed={active === -1}
        className={`rounded-full border px-3 py-1.5 text-[12px] font-semibold transition active:scale-[0.98] ${
          active === -1 ? 'border-accent bg-accent text-canvas' : 'border-line bg-panel text-ink/75 hover:border-accent/50'
        }`}
      >
        👎 Too heavy
      </button>
    </div>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="mt-6 text-[11px] font-semibold uppercase tracking-[0.14em] text-sub">{children}</h3>
  );
}





/**
 * Procedural vapor and bokeh backdrop: soft drifting radial blobs with
 * pointer parallax. Palette follows the active sandbox climate (cool icy
 * mist for humid heat and winter crisp, warm amber for rainy evening).
 * Pauses when the tab is hidden; static single frame under reduced motion.
 */
