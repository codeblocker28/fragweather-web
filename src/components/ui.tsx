import type { ReactNode } from 'react';

/** Small inline SVG icon set (stroke=currentColor, 24 viewBox). */
function base(path: ReactNode, filled = false) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth={filled ? 0 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {path}
    </svg>
  );
}

export const IconHome = () =>
  base(<path d="M12 3l9 8h-3v9a1 1 0 0 1-1 1h-4v-6h-2v6H7a1 1 0 0 1-1-1v-9H3l9-8z" />, true);
export const IconSearch = () =>
  base(
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.35-4.35" />
    </>,
  );
export const IconList = () =>
  base(
    <>
      <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
    </>,
  );
export const IconPin = () =>
  base(
    <>
      <path d="M12 21s-7-5.6-7-11a7 7 0 1 1 14 0c0 5.4-7 11-7 11z" />
      <circle cx="12" cy="10" r="2.6" />
    </>,
  );
export const IconShield = () =>
  base(<path d="M12 3l7 3v6c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6l7-3z" />);
export const IconLayers = () =>
  base(
    <>
      <path d="M12 3l9 5-9 5-9-5 9-5z" />
      <path d="M3 13l9 5 9-5" />
    </>,
  );
export const IconTrash = () =>
  base(<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5" />);
export const IconPlus = () => base(<path d="M12 5v14M5 12h14" />);
export const IconX = () => base(<path d="M6 6l12 12M18 6L6 18" />);
export const IconCheck = () => base(<path d="M4 12.5l5 5L20 6.5" />);
export const IconDownload = () => base(<path d="M12 4v11M7 11l5 5 5-5M4 20h16" />);
export const IconUpload = () => base(<path d="M12 15V4M7 9l5-5 5 5M4 20h16" />);
export const IconStar = () => (
  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-slateindigo" fill="currentColor" aria-hidden="true">
    <path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.3 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8L12 2z" />
  </svg>
);
export function IconRefresh({ spinning = false }: { spinning?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`h-5 w-5 ${spinning ? 'animate-spin' : ''}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 12a8 8 0 1 1-2.34-5.66M20 3v5h-5" />
    </svg>
  );
}

/** Circular suitability ring (Android ScoreRing parity: slate arc on mist track). */
export function ScoreRing({ value, size = 112 }: { value: number | null; size?: number }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const pct = value === null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke="#E3E7F2" strokeWidth="9" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="#3B5284"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
          style={{ transition: 'stroke-dashoffset .6s ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-bold leading-none text-ink [font-variant-numeric:tabular-nums]">
          {value === null ? '—' : value}
        </span>
        <span className="mt-0.5 text-[9px] font-medium uppercase tracking-widest text-secondary">
          suitability
        </span>
      </div>
    </div>
  );
}

/** Labeled progress bar (accords / breakdown / seasons). */
export function Bar({ label, value, max = 100, suffix }: { label: string; value: number; max?: number; suffix?: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between text-[13px]">
        <span className="text-ink/80">{label}</span>
        <span className="font-medium text-secondary [font-variant-numeric:tabular-nums]">
          {suffix ?? value}
        </span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-pilltrack">
        <div className="h-full rounded-full bg-slateindigo transition-all duration-500" style={{ width: `${pct}%` }} />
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
      className="flex shrink-0 items-center justify-center rounded-2xl bg-ice font-bold text-slateindigo"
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
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-medium ${
        active ? 'bg-slateindigo text-white' : 'bg-pilltrack text-ink/70'
      }`}
    >
      {children}
    </span>
  );
}

export const fmt = (n: number) => n.toLocaleString('en-US');
