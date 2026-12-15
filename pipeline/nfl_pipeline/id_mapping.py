"""Map Sleeper player IDs to NFL GSIS IDs (the nflverse key).

Order of precedence:
  1. PlayerIdOverride rows (manual fixes)
  2. The gsis_id Sleeper itself reports
  3. DynastyProcess's public ID map (sleeper_id <-> gsis_id), github.com/dynastyprocess/data
  4. ESPN id (Sleeper and nflverse both carry it)
  5. Normalized full name + position, disambiguated by birth date, then team
"""

from __future__ import annotations

import re
import unicodedata
from collections import defaultdict

import psycopg

from .fetch_stats import download_csv

DP_IDS_URL = "https://github.com/dynastyprocess/data/raw/master/files/db_playerids.csv"
SUFFIXES = {"jr", "sr", "ii", "iii", "iv", "v"}


def normalize_name(name: str) -> str:
    s = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z\s]", "", s.replace("-", " "))
    parts = [p for p in s.split() if p and p not in SUFFIXES]
    return " ".join(parts)


def _clean(v: str | None) -> str | None:
    v = (v or "").strip()
    return v if v and v != "NA" else None


def map_ids(conn: psycopg.Connection) -> dict:
    try:
        dp = {
            _clean(r.get("sleeper_id")): _clean(r.get("gsis_id"))
            for r in download_csv(DP_IDS_URL)
            if _clean(r.get("sleeper_id")) and _clean(r.get("gsis_id"))
        }
    except Exception as exc:  # optional source
        print(f"  DynastyProcess ID map skipped: {exc}")
        dp = {}

    with conn.cursor() as cur:
        cur.execute('SELECT "sleeperId","gsisId" FROM "PlayerIdOverride"')
        overrides = dict(cur.fetchall())
        cur.execute(
            """SELECT "sleeperId","fullName","position","team","birthDate","sleeperGsisId","espnId","active"
               FROM "Player" WHERE position IN ('QB','RB','WR','TE','FB')"""
        )
        sleeper = cur.fetchall()
        cur.execute('SELECT "gsisId","fullName","position","team","birthDate","espnId" FROM "NflPlayer"')
        nfl = cur.fetchall()

    known = {row[0] for row in nfl}
    by_espn = {row[5]: row[0] for row in nfl if row[5]}
    by_name: dict[str, list] = defaultdict(list)
    for row in nfl:
        by_name[normalize_name(row[1])].append(row)

    matches: dict[str, str] = {}
    used: set[str] = set(overrides.values())
    ambiguous: list[str] = []
    unmatched: list[str] = []
    # Active players first so a retired namesake never takes an active player's id.
    for sid, full, pos, team, birth, s_gsis, espn, active in sorted(sleeper, key=lambda r: not r[7]):
        if sid in overrides:
            matches[sid] = overrides[sid]
            continue
        cand = None
        for g in (_clean(s_gsis), dp.get(sid), by_espn.get(espn) if espn else None):
            if g and g in known and g not in used:
                cand = g
                break
        if not cand:
            pos_n = "RB" if pos == "FB" else pos
            rows = [r for r in by_name.get(normalize_name(full), []) if r[0] not in used and r[2] == pos_n]
            if len(rows) > 1 and birth:
                rows = [r for r in rows if r[4] == birth] or rows
            if len(rows) > 1 and team:
                rows = [r for r in rows if r[3] == team] or rows
            if len(rows) == 1:
                cand = rows[0][0]
            elif len(rows) > 1 and active:
                ambiguous.append(f"{full} ({team or '-'}): {[r[0] for r in rows]}")
            elif active and team:
                unmatched.append(f"{full} ({pos}, {team})")
        if cand:
            matches[sid] = cand
            used.add(cand)

    with conn.cursor() as cur:
        cur.execute('UPDATE "Player" SET "gsisId" = NULL WHERE "gsisId" IS NOT NULL')
        cur.executemany(
            """UPDATE "Player" p SET "gsisId" = n."gsisId", "draftYear" = n."draftYear",
                 "draftRound" = n."draftRound", "draftPick" = n."draftPick"
               FROM "NflPlayer" n WHERE n."gsisId" = %s AND p."sleeperId" = %s""",
            [(g, sid) for sid, g in matches.items()],
        )
    conn.commit()
    return {"matched": len(matches), "unmatched": unmatched, "ambiguous": ambiguous}
