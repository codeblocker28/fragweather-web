# FragWeather Web

The web PWA of [FragWeather](https://github.com/codeblocker28/fragweather) — an
offline-first fragrance recommender that pairs live weather physics with a
140,228-fragrance catalogue to rank your daily wardrobe. Full feature parity
with Android FragWeather v1.1.0, including the offline **Layering Lab**,
**community calibration**, and a **local wear-feedback loop**. Zero telemetry.

## Features

- **Home** — live RealFeel weather (Open-Meteo), Best Match hero card, ranked
  wardrobe (sprays & attars), mood filters (All · Hot & Humid · Fresh · Woody ·
  Attars · Evening), floating weather pill with manual refresh.
- **Suitability scoring (40/35/25)** — the exact Android engine ported to
  TypeScript: 40% seasonal community votes + 35% RealFeel-vs-accord physics +
  25% humidity/wind projection, adjusted by bounded community climate
  modifiers (±12) and your personal wear bias (±15).
- **Search & All** — instant offline FTS4 search over 140,228 fragrances in a
  Web Worker (sql.js WASM), live “% today” badges, paginated browsing.
- **Detail** — suitability ring with 40/35/25 breakdown, main accords, notes
  pyramid (top/middle/base), community seasons, perfumer, longevity/sillage/value.
- **Layering Lab** — deterministic offline pairing analysis (compatibility
  ring, verdict, today’s air fit, application order, expected profile, blended
  accords) across your wardrobe **and** the full catalogue, boosted by 253
  curated community pairings.
- **Wear feedback** — “How did it wear? 👍/👎” on the Best Match and Lab
  results; a bounded personal skin/climate bias (±15, band-weighted) learned
  100% locally in IndexedDB. Resettable in Privacy settings.
- **Custom scents & backup** — create custom sprays/attars that rank alongside
  catalogue bottles; export/import your wardrobe as JSON anytime.

## Privacy

- No accounts, no ads, no analytics or tracking SDKs — the only network calls
  are to Open-Meteo (weather + city geocoding), with coordinates rounded to
  2 decimal places (~1 km) and responses size/timeout-capped (512 KiB / 15 s)
  before they can affect scores.
- Wardrobe, wear feedback, weather cache and the decompressed catalogue cache
  live in IndexedDB on this device. Backups are disabled by the service
  worker’s runtime-only caching of data assets.
- `community_calibration.json` is SHA-256-verified at load
  (`202f8cac…0211`, same gate as Android); tampered data fails safe to
  uncalibrated scoring.

## Data preparation

The catalogue ships as a slim 17 MB SQLite build (8 MB gzipped) generated from
the Android catalogue:

```bash
npm run prepare-db   # reads C:\Projects\FragWeather\app\src\main\assets\perfumes.db
```

`public/data/perfumes.db` is a git-ignored local build artifact, while the
compressed `public/data/perfumes.db.gz` (8.5 MB) is tracked so Cloudflare
Pages builds from a fresh clone include the catalogue with zero extra steps.
Regenerate both with the script above whenever the source catalogue changes.
`public/data/community_calibration.json` is tracked and precached by
the service worker.

## Develop

```bash
npm install
npm run dev        # Vite dev server
npm test           # Vitest (scoring, calibration, layering, wear bias, weather)
npm run build      # tsc + Vite production bundle + PWA service worker
npm run preview    # serve dist/
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the exact scoring formulas,
database slimming strategy, and IndexedDB schema.

## Credits

Crafted by **Nazmul Arnob** —
[GitHub @codeblocker28](https://github.com/codeblocker28) ·
[LinkedIn](https://www.linkedin.com/in/md-nazmul-hossain-arnob) ·
[codeblocker28@gmail.com](mailto:codeblocker28@gmail.com) ·
[Instagram @arnob_onlypains](https://www.instagram.com/arnob_onlypains)

Weather data: [Open-Meteo](https://open-meteo.com). Fragrance catalogue data
derived from Fragrantica community data.

## License

GNU GPLv3 — see [LICENSE](LICENSE), same as the Android app.
