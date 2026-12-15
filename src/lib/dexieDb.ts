import Dexie, { type Table } from 'dexie';

/**
 * IndexedDB schema (Dexie) mirroring the Android Room v3 wardrobe 1:1.
 * Room `wardrobe_items` fields -> `wardrobe` store; the DataStore
 * `weather_cache` -> `weatherCache` store. See ARCHITECTURE.md.
 */
export interface WardrobeRecord {
  id?: number; // ++id (Room @PrimaryKey(autoGenerate=true))
  perfumeId: number; // catalogue perfumes.id, 0 = custom bottle
  name: string;
  brand: string;
  format: string; // 'SPRAY' | 'ATTAR'  (Room `format`, WardrobeFormat.name)
  concentration: string; // 'EDP' | 'EDT' | ... / 'Pure Oil' etc.
  sizeMl: number | null;
  customAccords: string; // pipe-weighted "citrus:100|oud:80", '' for catalogue
  primarySeason: string; // ALL_SEASON | WINTER | SPRING | SUMMER | FALL
  addedAt: number; // epoch ms
}

export interface WeatherCacheRecord {
  id: string; // always 'current' (single-slot cache, like DataStore keys)
  temperatureC: number;
  apparentTemperatureC: number;
  humidityPercent: number;
  windSpeedKmh: number;
  isDay: boolean;
  weatherCode: number;
  latitude: number;
  longitude: number;
  fetchedAtMillis: number;
}

export interface MetaRecord {
  key: string;
  value: string;
}

/** Cached decompressed catalogue bytes (opened offline in <200ms on revisit). */
export interface BinaryCacheRecord {
  key: string; // 'perfumes.db'
  bytes: Uint8Array;
  schemaVersion: number; // web DB user_version the bytes were built from
  savedAt: number; // epoch ms
}

/** Local wear-feedback row (mirrors Android WearFeedbackEntity). */
export interface WearFeedbackRecordRow {
  id?: number;
  primaryKey: string;
  secondaryKey: string;
  realFeelC: number;
  humidity: number;
  isDay: boolean;
  rating: number; // 1 | -1
  createdAt: number;
}

class FragWeatherDB extends Dexie {
  wardrobe!: Table<WardrobeRecord, number>;
  weatherCache!: Table<WeatherCacheRecord, string>;
  meta!: Table<MetaRecord, string>;
  binaryCache!: Table<BinaryCacheRecord, string>;
  wearFeedback!: Table<WearFeedbackRecordRow, number>;

  constructor() {
    super('fragweather-web');
    this.version(1).stores({
      wardrobe: '++id, perfumeId, format, addedAt',
      weatherCache: 'id',
      meta: 'key',
    });
    // v2: binary cache for the decompressed catalogue DB (worker startup).
    this.version(2).stores({
      binaryCache: 'key',
    });
    // v3: wear-feedback table (additive). The upgrade handler is explicit
    // and non-destructive: existing wardrobe/weather/meta/binaryCache rows
    // are preserved untouched; only the new empty table is added.
    this.version(3)
      .stores({
        wearFeedback: '++id, primaryKey, secondaryKey, createdAt',
      })
      .upgrade(async () => {
        /* additive schema change — no existing rows to migrate */
      });
  }
}

export const db = new FragWeatherDB();
