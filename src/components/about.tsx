import { useRef, useState } from 'react';
import { IconDownload, IconShield, IconTrash, IconUpload, fmt } from './ui';
import { downloadWardrobeBackup, importWardrobeJSON } from '../lib/wardrobe';

export function AboutView(props: {
  wardrobeCount: number;
  wearCount: number;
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
        : 'No valid scents found in that file.';
      await props.onImported(msg);
    } catch (e) {
      await props.onImported(e instanceof Error ? e.message : 'Import failed.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div>
      <p className="tnum text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">Private by design</p>
      <h1 className="mt-1.5 text-[30px] font-semibold tracking-tight">About FragWeather</h1>

      <div className="mt-6 grid gap-3 lg:grid-cols-3">
        <section className="rounded-outer border border-line bg-panel p-6 lg:col-span-2">
          <div className="flex items-center gap-3">
            <span className="rounded-full border border-line bg-overlay p-2.5 text-accent">
              <IconShield />
            </span>
            <h2 className="text-[18px] font-semibold">100% Private &amp; Free</h2>
          </div>
          <ul className="mt-4 space-y-2.5 text-[14px] leading-relaxed text-ink/80">
            <li>
              <strong className="font-semibold text-ink">No accounts, no ads, no analytics.</strong> Everything stays
              in this browser.
            </li>
            <li>
              <strong className="font-semibold text-ink">Local storage only.</strong> Your wardrobe, wear feedback
              and weather cache live in IndexedDB on this device.
            </li>
            <li>
              <strong className="font-semibold text-ink">Offline catalogue.</strong> The 140,228 fragrance database
              downloads once (8 MB) and then works fully offline.
            </li>
            <li>
              <strong className="font-semibold text-ink">Approximate location.</strong> Coordinates are rounded to
              2 decimal places and sent only to Open-Meteo over HTTPS when you refresh weather.
            </li>
            <li>
              <strong className="font-semibold text-ink">Yours to keep.</strong> Export a JSON backup anytime and
              import it on any browser or device.
            </li>
          </ul>

          <p className="mt-6 text-[13px] font-semibold">
            Wardrobe backup{' '}
            <span className="tnum font-normal text-sub">· {props.wardrobeCount} scent(s) on this device</span>
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button
              onClick={() => void downloadWardrobeBackup()}
              className="flex items-center gap-2 rounded-full bg-accent px-5 py-3 text-[14px] font-semibold text-canvas transition duration-300 ease-studio active:scale-[0.98]"
            >
              <IconDownload /> Export (.json)
            </button>
            <button
              onClick={() => fileRef.current?.click()}
              disabled={busy}
              className="flex items-center gap-2 rounded-full border border-line bg-overlay px-5 py-3 text-[14px] font-semibold transition hover:border-accent/50 active:scale-[0.98] disabled:opacity-50"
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

          <div className="mt-6 border-t border-line pt-4">
            <p className="text-[13px] font-semibold">
              Wear feedback{' '}
              <span className="tnum font-normal text-sub">
                · {props.wearCount} local entr{props.wearCount === 1 ? 'y' : 'ies'} shaping your personal bias
              </span>
            </p>
            {confirmWear ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <p className="flex-1 text-[13px] text-red-400">Forget all wear feedback? Scores return to community only.</p>
                <button
                  onClick={async () => {
                    await props.onResetWear();
                    setConfirmWear(false);
                  }}
                  className="rounded-full bg-red-500 px-4 py-2 text-[13px] font-semibold text-white active:scale-[0.98]"
                >
                  Reset
                </button>
                <button onClick={() => setConfirmWear(false)} className="rounded-full border border-line bg-overlay px-4 py-2 text-[13px] font-semibold active:scale-[0.98]">
                  Keep
                </button>
              </div>
            ) : (
              <button onClick={() => setConfirmWear(true)} className="mt-1.5 text-[13px] font-medium text-red-400 hover:underline">
                Reset wear feedback…
              </button>
            )}
          </div>

          <div className="mt-6 border-t border-line pt-4">
            {confirmReset ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="flex-1 text-[13px] text-red-400">Remove all {props.wardrobeCount} scent(s)? This cannot be undone.</p>
                <button
                  onClick={async () => {
                    await props.onReset();
                    setConfirmReset(false);
                  }}
                  className="rounded-full bg-red-500 px-4 py-2 text-[13px] font-semibold text-white active:scale-[0.98]"
                >
                  Clear all
                </button>
                <button onClick={() => setConfirmReset(false)} className="rounded-full border border-line bg-overlay px-4 py-2 text-[13px] font-semibold active:scale-[0.98]">
                  Keep
                </button>
              </div>
            ) : (
              <button onClick={() => setConfirmReset(true)} className="text-[13px] font-medium text-red-400 hover:underline">
                Clear wardrobe…
              </button>
            )}
          </div>
        </section>

        <aside className="rounded-outer border border-line bg-panel p-6">
          <p className="text-[13px] font-semibold">About FragWeather</p>
          <p className="mt-2 text-[14px] text-sub">
            Crafted by <span className="font-semibold text-ink">Nazmul Arnob</span>
          </p>
          <div className="mt-3 flex flex-col gap-2 text-[13.5px]">
            <a href="https://github.com/codeblocker28" target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
              GitHub · @codeblocker28
            </a>
            <a href="mailto:codeblocker28@gmail.com" className="font-medium text-accent hover:underline">
              codeblocker28@gmail.com
            </a>
            <a href="https://www.instagram.com/arnob_onlypains" target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
              Instagram · @arnob_onlypains
            </a>
          </div>
          <p className="tnum mt-5 text-[11px] leading-relaxed text-sub">
            Version 1.1.0 · Browser-cached catalogue: 140,228 fragrances · Weather: Open-Meteo
          </p>
        </aside>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// DETAIL SHEET
// ---------------------------------------------------------------------------
