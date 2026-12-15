# FragWeather Web — Architecture (Phase 0: Data Layer)

Web port of the Android app in `C:\Projects\FragWeather`. This document
records the exact ported scoring formulas, the slimmed catalogue database,
and the IndexedDB schema. **Updated through the Phase 2 redesign** — the
catalogue worker, wardrobe storage, weather client, and the full UI are
implemented and verified; the presentation layer is now the interactive
scent studio described in §6 (`src/App.tsx`), with all Phase 1 engines and
offline guarantees preserved beneath it.

## 1. Sources inspected (Android project)

| Piece | Location |
| --- | --- |
| Suitability engine (40/35/25) | `app/src/main/java/com/fragweather/app/scoring/ScoringEngine.kt` |
| Mood filters | `ui/HomeScreen.kt` (`MoodFilter` enum, lines ~350–371) |
| Weather client | `data/WeatherRepository.kt` (Open-Meteo, 2 h DataStore cache) |
| Catalogue DB | `app/src/main/assets/perfumes.db` (read-only FTS4, `user_version=2`) |
| Wardrobe (Room v3) | `data/WardrobeDatabase.kt` (`wardrobe_items`) |

Weather request (no API key):

```
GET https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}
    &current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,is_day,weather_code
```

Cached 2 hours; a cached reading within ±0.25° of the requested coordinates
is reused. `apparent_temperature` is the RealFeel used by the engine.

## 2. Suitability scoring — exact port (`src/lib/scoring.ts`)

```
total = round(0.40*seasonal + 0.35*accordPhysics + 0.25*projection) clamp 0..100
season = month in {12,1,2}→WINTER, {3,4,5}→SPRING, {6,7,8}→SUMMER, else AUTUMN
```

### 2.1 Seasonal votes (40%)

- If total season votes ≤ 0 **or** `people` ≤ 0 → neutral **50**.
- `share = currentSeasonVotes / totalVotes`
- `absolute = min(100, share * 200)` (50% share ⇒ 100)
- `relative = currentSeasonVotes / bestSeasonVotes * 100`
- `seasonal = round(0.7*absolute + 0.3*relative)` clamp 0..100

### 2.2 Accord physics (35%) — RealFeel vs ideal temperature

Ideal RealFeel per accord family (first substring match wins — branch
order is part of the spec; e.g. "fresh spicy" matches the fresh branch):

| Match (substring of lowercased accord) | Ideal °C |
| --- | --- |
| citrus, aquatic, fresh, green, marine, ozonic, herbal | 28 |
| fruity, tropical, melon, coconut | 26 |
| white floral, floral, yellow floral, violet | 22 |
| sweet, honey, vanilla, gourmand, caramel | 18 |
| woody, aromatic, lavender, sage, rosemary, spicy, aromatic spicy, fresh spicy | 17 |
| powdery, musky, musk, iris, aldehyde, clean | 16 |
| amber, animalic, leather, tobacco, oud, patchouli, earthy, smoky, incense, balsamic | 12 |
| (fallback) | 21 |

`idealTemperature` = score-weighted average over the **top-3 accords**
(22.0 if none). `accordPhysics = round(100 − |RealFeel − ideal| × 4)` clamp 0..100.

### 2.3 Humidity/wind projection (25%)

Starts at **60**. Family flags from the top-3 accord names:
fresh = contains citrus/aquatic/fresh/green/marine ·
heavy = amber/vanilla/powdery/animalic/leather/sweet/woody ·
delicate = floral/white floral/powdery/musky/aldehyde.

| Condition | Adjustment |
| --- | --- |
| humidity ≥ 75% | fresh **+18**, heavy **−14** |
| humidity ≤ 35% | heavy **+10**, fresh **−8** |
| wind ≥ 25 km/h | heavy **+16**, delicate **−16** |
| wind ≤ 6 km/h | delicate **+12**, heavy **−8** |

Result rounded and clamped 0..100. The engine also emits the same
explanation notes as Android ("Humid air boosts fresh projection.", …).

### 2.4 Custom bottles (`scoreWardrobe`)

Catalogue bottles score from their row. Custom bottles
(`perfumeId = 0` or non-empty `customAccords`) score from a synthetic
row: primary season gets **100** votes vs **10** for each other season
(`ALL_SEASON` → 25/25/25/25), `people = 100`, accords =
`encodeCustomAccords` (pipe weights **100, 80, 60, …**) or `"aromatic:100"`.

### 2.5 Recommended note chips (by RealFeel)

| RealFeel | Base chips |
| --- | --- |
| ≥ 30°C | Citrus, Bergamot, Aquatic, Green Notes, Mint |
| ≥ 23°C | Fresh Spicy, Fruity, White Floral, Bergamot |
| ≥ 16°C | Woody, Aromatic, Floral, Lavender |
| else | Amber, Vanilla, Spicy, Leather, Woody |

Extras: humidity ≥ 75% → +Aquatic · humidity ≤ 35% → +Powdery ·
wind ≥ 25 km/h → +Woody. De-duplicated, max 6.

### 2.6 Mood filters (`MoodFilter`, Home pill bar)

Operates on the bottle's top accord terms (lowercase substrings) + today's score:

| Mood | Predicate |
| --- | --- |
| All | always true |
| Hot & Humid | weather ≠ null ∧ RealFeel ≥ 25°C ∧ accordPhysics ≥ 60 |
| Fresh | any term contains fresh / aquatic / citrus / green / fruity |
| Woody | any term contains woody / oud / cedar / sandal / vetiver |
| Attars | wardrobe format = `ATTAR` |
| Evening | any term contains amber / vanilla / oud / leather / spicy / tobacco / coffee / smoky |

## 3. Catalogue database — before/after

| | Android source | Web build |
| --- | --- | --- |
| File | `app/src/main/assets/perfumes.db` | `public/data/perfumes.db` (+ `.gz`) |
| Size | **114,696,192 bytes** (109.4 MiB) | **17,968,640 bytes** (17.1 MiB) · gz **8,544,363 bytes** (8.1 MiB) |
| SHA-256 | `b31c0f29…01d9` | `68c2194dac0dcf651e69b375f45523419fc040c97a785a82df4706e66ac80a39` |
| Rows | 140,228 perfumes + 140,228 FTS | 140,228 perfumes (no FTS) |
| `user_version` | 2 | 1 (web schema) |
| Page size | 4096 | 512, VACUUM, no secondary indexes |

Both files are far under the 20 MB target and Cloudflare Pages' 25 MiB
single-file limit. Builder: `scripts/prepare_web_db.py` (idempotent,
prints sizes, exits non-zero if ≥ 20 MB). Round-trip decode of 200 sampled
rows is asserted in the script.

### 3.1 Kept / dropped / encoded

- **Dropped columns:** `slug`, `url` (10.4 MB of text), `description`
  (29.5 MB), `notes_flat`, `have`, `want`, `collection`,
  `day`, `night`.
- **Dropped tables:** all FTS4 shadow tables (`perfumes_fts*`). Search is
  done in-browser (see §4).
- **Dictionary tables:** `brands` (8,297 distinct), `genders`
  (female/male/unisex), `terms` (**5,677** accord+note+perfumer names, frequency-ordered).
- **Encoded text:** `accords` = `"termId:weight|…"` top-6 with weights
  (engine uses top-3, mood filters top-4 — scoring-identical);
  `notes_top/middle/base` = `"termId|…"` names only (weights dropped —
  the only fidelity loss; pyramid shows names without scores);
  `perfumers` = `"termId|…"` names (kept for the Detail screen).
- **Scaled integers:** `rating_x100`, `longevity_x10`, `sillage_x10`,
  `price_value_x10` (decode ÷100 / ÷10 in `src/lib/catalogueDecode.ts`).
- `people` is kept for parity even though it equals `vote_count` on all
  140,228 source rows (verified by the builder).

Web `perfumes` columns: `id, name, brand_id, gender_id, year, rating_x100,
vote_count, longevity_x10, sillage_x10, price_value_x10, winter, spring,
summer, autumn, people, accords, notes_top, notes_middle, notes_base, perfumers`
+ `meta(key,value)` (`schema_version`, `source_rows`, format notes).

## 4. Runtime search — Web Worker + in-memory FTS4 (implemented, Phase 1)

`src/workers/catalogue.worker.ts` owns sql.js (WASM at
`/wasm/sql-wasm.wasm`, zero CDN), the gunzipped DB bytes, the `terms`
vocabulary, and an in-memory FTS4 index. Typed RPC from
`src/lib/catalogue.ts`: `init()` → `{rowCount, fromCache, ftsReady, initMs}`,
`search(query, limit)`, `getById(id)` → decoded `WebPerfume`.

- **IndexedDB binary cache (Dexie `binaryCache` store):** decompressed
  bytes are stored keyed by web-DB schema version — repeat visits skip
  fetch + gunzip and open offline (main thread also gets a CacheFirst
  service-worker runtime cache for `/data/` and `/wasm/`).
- **FTS4 verified present** in the installed sql.js build (SQLite 3.54.1).
  Unlike Android's Porter tokenizer, multi-term `token* AND token*`
  prefix queries work across columns here. The worker still strictly
  sanitizes input to `[a-z0-9]` tokens (quotes/operators/keywords
  stripped), so MATCH can never throw; residual errors fall back to
  LIKE, and an empty query returns the most-voted fragrances.
  FTS build over 140,228 rows measured at ~1.2 s (Node smoke test).
- `getById` returns decoded accords, Top/Middle/Base notes, perfumers,
  `communitySeasons` votes, rating, voteCount, year, gender,
  longevity/sillage/value (`src/lib/catalogueDecode.ts`).

## 5. IndexedDB schema (Dexie — `src/lib/dexieDb.ts`)

Mirrors Room v3 `wardrobe_items` 1:1 plus the DataStore weather cache:

| Store | Key | Indexes | Fields |
| --- | --- | --- | --- |
| `wardrobe` | `++id` | `perfumeId`, `format`, `addedAt` | `id, perfumeId, name, brand, format ('SPRAY'\|'ATTAR'), concentration, sizeMl, customAccords, primarySeason, addedAt` |
| `weatherCache` | `id` (=`'current'`, single slot) | — | `temperatureC, apparentTemperatureC, humidityPercent, windSpeedKmh, isDay, weatherCode, latitude, longitude, fetchedAtMillis` |
| `meta` | `key` | — | `value` |
| `binaryCache` (Dexie v2) | `key` (=`'perfumes.db'`) | — | `bytes` (decompressed DB), `schemaVersion`, `savedAt` |

Wardrobe helpers (`src/lib/wardrobe.ts`): add/remove/list/clear/isInWardrobe
for catalogue sprays, custom sprays, and custom attars; `exportWardrobeJSON`
(+ download) and schema-validated `importWardrobeJSON` (invalid items are
skipped and reported, never fatal).

Weather client (`src/api/weather.ts`): browser geolocation rounded to
2 decimal places, Open-Meteo forecast fetch, manual city search via the
Geocoding API, 30-minute Dexie cache (stale cache wins over network
errors), `forceRefresh` for manual refresh.

## 6. Project layout & PWA

```
fragweather-web/
  scripts/prepare_web_db.py     # Android DB -> slim web DB (+gz), asserts <20MB
  public/data/perfumes.db(.gz)  # 17.43 MB / 8.29 MB (gitignored, regenerated)
  public/wasm/sql-wasm.wasm     # copied from node_modules/sql.js/dist
  public/icons/icon-192.png     # from Android app_icon.png
  src/lib/scoring.ts            # exact 40/35/25 + mood port (pure TS)
  src/lib/scoring.test.ts       # Vitest edge cases (31 tests, Android parity incl. doc values 100/14/65)
  src/lib/catalogue.ts          # main-thread typed RPC client for the worker
  src/lib/catalogueDecode.ts    # terms decoding + WebPerfume/SearchHit types
  src/workers/catalogue.worker.ts # sql.js + FTS4 + IndexedDB binary cache
  src/lib/wardrobe.ts           # Dexie wardrobe CRUD + JSON backup/restore
  src/api/weather.ts            # Open-Meteo forecast + geocoding, 30-min cache
  src/lib/dexieDb.ts            # IndexedDB schema (Room v3 mirror + binaryCache)
  src/main.tsx                  # app entry (theme applied pre-paint)
  src/App.tsx                   # Studio/Catalogue/Wardrobe/Lab/About views + sheets
  src/components/ui.tsx         # Phosphor icons (single weight) + themed primitives
  src/lib/atomizer.ts           # canvas mist engine (Test Spray + dual plume)
  vite.config.ts                # react + VitePWA (runtime CacheFirst for /data/, /wasm/)
```

Vite + React + TypeScript + Tailwind (Mist & Slate tokens mirrored from
Android `Theme.kt`) + `vite-plugin-pwa`. The DB/WASM are **runtime-cached,
never precached**, keeping first install light (~314 KiB precache).

Verified: `npm run build` (tsc strict + Vite + PWA) succeeds; `dist/`
contains `data/perfumes.db(.gz)` + `wasm/sql-wasm.wasm` with matching hashes.

**Next phases (not started):** catalogue load + in-memory FTS search UI,
wardrobe CRUD on Dexie, live weather fetch with the 2 h cache rule,
Home ranked shelf + Detail screen.
