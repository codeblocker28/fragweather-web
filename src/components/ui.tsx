import { useEffect, useRef, useState, type ReactNode } from 'react';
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
