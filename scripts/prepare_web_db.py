#!/usr/bin/env python3
"""Prepare a browser-WASM (sql.js) build of the FragWeather catalogue.

Source : C:/Projects/FragWeather/app/src/main/assets/perfumes.db  (Android, ~110 MB)
Output : public/data/perfumes.db + public/data/perfumes.db.gz     (strictly < 25 MiB, Cloudflare Pages per-file limit)

Slimming strategy (the 40/35/25 engine only reads season votes,
people/vote_count and the TOP-3 accords, so these trims are scoring-neutral):
  * drop FTS4 shadow tables (browser: indexed scan or in-memory FTS4
    built from name/brand/accords at runtime)
  * drop columns not needed on web v1: slug, url, description, notes_flat,
    have, want (collection kept for attar detection)
  * accords: keep top-6 WITH weights, dictionary-encoded (see below)
  * notes: keep all names per layer, weights dropped, dictionary-encoded
  * perfumers: pipe-separated names, dictionary-encoded (kept for Detail)
  * brand (8,297 distinct) / gender (3 distinct) -> dictionary tables
  * ratings stored scaled as INTEGER (x100 / x10) — compact SQLite varints
  * page_size=512, VACUUM, no secondary indexes (140k-row scans and
    JS-side sorts are trivial; indexes would cost megabytes)

Dictionary encoding: accord names and note names are replaced by ids into
the `terms` table. Formats (pipe-joined, same order as source):
  accords      -> "termId:weight|termId:weight|..."   (top 6)
  notes_*      -> "termId|termId|..."                  (names only)
Decoding needs only the terms table shipped in the same file.
"""
import gzip
import re
import sqlite3
import sys
from collections import Counter
from pathlib import Path

SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(
    r"C:\Projects\FragWeather\app\src\main\assets\perfumes.db")
OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "data"
DB_OUT = OUT_DIR / "perfumes.db"
GZ_OUT = OUT_DIR / "perfumes.db.gz"

ACCORDS_KEEP = 6
WEB_USER_VERSION = 3


def accord_terms(raw: str):
    """[(name, weight)] in source order."""
    out = []
    for part in (raw or "").split("|"):
        if not part:
            continue
        name, _, w = part.rpartition(":")
        out.append((name, int(w) if w.isdigit() else 100))
    return out


def note_names(raw: str):
    return [p.rsplit(":", 1)[0] for p in (raw or "").split("|") if p]


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    src = sqlite3.connect(f"file:{SOURCE}?mode=ro", uri=True)
    src.row_factory = sqlite3.Row

    people_ne_votes = src.execute(
        "SELECT COUNT(*) FROM perfumes WHERE people != vote_count").fetchone()[0]
    print(f"people != vote_count rows: {people_ne_votes}")

    brands = [r[0] for r in src.execute(
        "SELECT DISTINCT brand FROM perfumes ORDER BY brand")]
    brand_id = {b: i + 1 for i, b in enumerate(brands)}
    genders = [r[0] for r in src.execute(
        "SELECT DISTINCT gender FROM perfumes ORDER BY gender")]
    gender_id = {g: i + 1 for i, g in enumerate(genders)}

    # --- vocabulary pass (frequency order -> smallest ids most used) ---
    freq = Counter()
    for r in src.execute("SELECT accords, notes_top, notes_middle, notes_base, perfumers FROM perfumes"):
        for name, _ in accord_terms(r[0]):
            freq[name] += 1
        for col in (r[1], r[2], r[3], r[4]):
            freq.update(note_names(col))
    terms_sorted = [t for t, _ in freq.most_common()]
    term_id = {t: i + 1 for i, t in enumerate(terms_sorted)}
    print(f"vocab terms={len(terms_sorted)} brands={len(brands)} genders={genders}")

    if DB_OUT.exists():
        DB_OUT.unlink()
    dst = sqlite3.connect(DB_OUT)
    dst.execute("PRAGMA page_size=512")
    dst.execute("PRAGMA journal_mode=OFF")
    dst.execute("PRAGMA synchronous=OFF")
    dst.executescript(
        """
        CREATE TABLE perfumes (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            brand_id INTEGER NOT NULL,
            is_attar_ctx INTEGER NOT NULL,
            gender_id INTEGER NOT NULL,
            year INTEGER,
            rating_x100 INTEGER NOT NULL,
            vote_count INTEGER NOT NULL,
            longevity_avg REAL NOT NULL,
            sillage_avg REAL NOT NULL,
            price_value_x10 INTEGER NOT NULL,
            winter INTEGER NOT NULL, spring INTEGER NOT NULL,
            summer INTEGER NOT NULL, autumn INTEGER NOT NULL,
            day INTEGER NOT NULL, night INTEGER NOT NULL,
            people INTEGER NOT NULL,
            accords TEXT NOT NULL,
            notes_top TEXT NOT NULL,
            notes_middle TEXT NOT NULL,
            notes_base TEXT NOT NULL,
            perfumers TEXT NOT NULL
        );
        CREATE TABLE brands (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
        CREATE TABLE genders (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
        CREATE TABLE terms (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
        CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        """
    )
    dst.executemany("INSERT INTO brands(id,name) VALUES (?,?)",
                    [(i + 1, b) for i, b in enumerate(brands)])
    dst.executemany("INSERT INTO genders(id,name) VALUES (?,?)",
                    [(i + 1, g) for i, g in enumerate(genders)])
    dst.executemany("INSERT INTO terms(id,name) VALUES (?,?)",
                    [(i + 1, t) for i, t in enumerate(terms_sorted)])

    def enc_accords(raw: str) -> str:
        return "|".join(f"{term_id[n]}:{w}" for n, w in accord_terms(raw)[:ACCORDS_KEEP])

    def enc_notes(raw: str) -> str:
        return "|".join(str(term_id[n]) for n in note_names(raw))

    # Android isAttarProduct context (name+brand+collection tokens), precomputed
    # so the web DB stays lean: 1 when any attar token is present.
    attar_tokens = {"attar", "oil", "mukhallat", "dehn", "dehnal"}

    def attar_ctx(r) -> int:
        text = f"{r['name']} {r['brand']} {r['collection'] or ''}".lower()
        toks = set(re.split(r"[^a-z0-9]+", text))
        return 1 if toks & attar_tokens else 0

    rows = src.execute(
        """SELECT id,name,brand,collection,gender,year,rating_avg,vote_count,
                  longevity_avg,sillage_avg,price_value_avg,
                  winter,spring,summer,autumn,day,night,people,
                  accords,notes_top,notes_middle,notes_base,perfumers
           FROM perfumes ORDER BY id"""
    )
    batch = []
    for r in rows:
        batch.append((
            r["id"], r["name"], brand_id[r["brand"]], attar_ctx(r), gender_id[r["gender"]],
            r["year"], round(r["rating_avg"] * 100), r["vote_count"],
            (r["longevity_avg"] or 0.0), (r["sillage_avg"] or 0.0),
            round(r["price_value_avg"] * 10),
            r["winter"], r["spring"], r["summer"], r["autumn"],
            r["day"], r["night"], r["people"],
            enc_accords(r["accords"]),
            enc_notes(r["notes_top"]), enc_notes(r["notes_middle"]),
            enc_notes(r["notes_base"]), enc_notes(r["perfumers"]),
        ))
        if len(batch) >= 5000:
            dst.executemany(
                "INSERT INTO perfumes VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                batch)
            batch = []
    if batch:
        dst.executemany(
            "INSERT INTO perfumes VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            batch)

    count = dst.execute("SELECT COUNT(*) FROM perfumes").fetchone()[0]
    dst.executemany(
        "INSERT INTO meta(key,value) VALUES (?,?)",
        [
            ("schema_version", str(WEB_USER_VERSION)),
            ("source_rows", str(count)),
            ("accords_format", f"termId:weight pipe-joined, top{ACCORDS_KEEP}, decode via terms"),
            ("notes_format", "termId pipe-joined (names only, weights dropped), decode via terms"),
            ("perfumers_format", "termId pipe-joined names, decode via terms"),
            ("day_night", "community day/night votes kept for occasion fit"),
            ("rating_scale", "rating_x100=rating_avg*100; longevity/sillage raw REAL averages; price x10"),
            ("people_note", "people == vote_count on all source rows (kept for parity)"),
        ],
    )
    dst.commit()

    # --- round-trip verification on a sample ---
    vocab = {i + 1: t for i, t in enumerate(terms_sorted)}
    for sid, sacc, stop, sperf in src.execute(
            "SELECT id, accords, notes_top, perfumers FROM perfumes WHERE accords != '' LIMIT 200"):
        got = dst.execute(
            "SELECT accords, notes_top, perfumers FROM perfumes WHERE id=?", (sid,)).fetchone()
        dec_acc = [(vocab[int(p.split(":")[0])], int(p.split(":")[1]))
                   for p in got[0].split("|") if p]
        assert dec_acc == accord_terms(sacc)[:ACCORDS_KEEP], (sid, dec_acc, sacc)
        dec_notes = [vocab[int(p)] for p in got[1].split("|") if p]
        assert dec_notes == note_names(stop), (sid, dec_notes, stop)
        dec_perf = [vocab[int(p)] for p in got[2].split("|") if p] if got[2] else []
        assert dec_perf == note_names(sperf), (sid, dec_perf, sperf)
    print("round-trip check passed (200 sampled rows)")

    dst.execute("VACUUM")
    dst.execute(f"PRAGMA user_version={WEB_USER_VERSION}")
    dst.commit()
    dst.close()
    src.close()

    db_bytes = DB_OUT.stat().st_size
    with open(DB_OUT, "rb") as f_in, gzip.GzipFile(
            filename="", mode="wb", fileobj=open(GZ_OUT, "wb"), mtime=0,
            compresslevel=9) as f_out:
        f_out.write(f_in.read())
    gz_bytes = GZ_OUT.stat().st_size

    print(f"source:      {SOURCE.stat().st_size} bytes ({SOURCE.stat().st_size/1e6:.2f} MB)")
    print(f"web db:      {DB_OUT}  {db_bytes} bytes ({db_bytes/1e6:.2f} MB)")
    print(f"web db.gz:   {GZ_OUT}  {gz_bytes} bytes ({gz_bytes/1e6:.2f} MB)")
    # Hard constraint is Cloudflare Pages' 25 MiB (26,214,400 B) per-file limit.
    ok = db_bytes < 26_214_400 and gz_bytes < 26_214_400
    print("UNDER 25 MiB:", ok)
    print("rows:", count)
    if not ok:
        sys.exit(2)


if __name__ == "__main__":
    main()
