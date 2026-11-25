"""Map NBA person IDs to Sleeper player IDs.

Order of precedence:
  1. PlayerIdOverride rows (manual fixes)
  2. Normalized full name, disambiguated by team, then by age (Sleeper birthdate
     vs NBA-reported season age), then by Sleeper's active flag
  3. Last name + first initial + team (catches nicknames like "Nic" vs "Nicolas")
"""

from __future__ import annotations

import re
import unicodedata
from collections import defaultdict
from datetime import date

import psycopg

SUFFIXES = {"jr", "sr", "ii", "iii", "iv", "v"}

# Sleeper and NBA occasionally disagree on team abbreviations.
TEAM_ALIASES = {"GS": "GSW", "NO": "NOP", "NY": "NYK", "SA": "SAS", "PHO": "PHX", "UTAH": "UTA", "WSH": "WAS"}


def normalize_name(name: str) -> str:
    s = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z\s]", "", s.replace("-", " "))
    parts = [p for p in s.split() if p and p not in SUFFIXES]
    return " ".join(parts)


def norm_team(team: str | None) -> str | None:
    if not team:
        return None
    t = team.upper()
    return TEAM_ALIASES.get(t, t)


def _age_on(birth: date | None, on: date) -> int | None:
    if not birth:
        return None
    return on.year - birth.year - ((on.month, on.day) < (birth.month, birth.day))


def map_ids(conn: psycopg.Connection, season: str, recent_from: str | None = None) -> dict:
    # Age reported by NBA is as of Feb 1 of the season.
    age_ref = date(int(season[:4]) + 1, 2, 1)
    with conn.cursor() as cur:
        cur.execute('SELECT "sleeperId","nbaId" FROM "PlayerIdOverride"')
        overrides = {nba: sid for sid, nba in cur.fetchall()}

        cur.execute('SELECT "sleeperId","fullName","firstName","lastName","team","birthDate","active" FROM "Player"')
        sleeper = cur.fetchall()

        # Relevant NBA players: on a roster now, or played in the last few seasons.
        cur.execute(
            """SELECT n."nbaId", n."fullName", n."firstName", n."lastName",
                      COALESCE(n.team, s.team) AS team, s.age
               FROM "NbaPlayer" n
               LEFT JOIN LATERAL (
                 SELECT team, age, season FROM "PlayerSeasonStats" ps
                 WHERE ps."nbaId" = n."nbaId" ORDER BY season DESC LIMIT 1
               ) s ON true
               WHERE n."onRoster" OR s.season >= %s""",
            (recent_from or season,),
        )
        nba = cur.fetchall()

    by_name: dict[str, list] = defaultdict(list)
    by_last_team: dict[tuple, list] = defaultdict(list)
    for row in sleeper:
        sid, full, first, last, team, birth, active = row
        by_name[normalize_name(full)].append(row)
        by_last_team[(normalize_name(last), norm_team(team))].append(row)

    matches: dict[int, str] = {}
    used: set[str] = set(overrides.values())
    unmatched: list[str] = []
    ambiguous: list[str] = []

    for nba_id, full, first, last, team, age in nba:
        if nba_id in overrides:
            matches[nba_id] = overrides[nba_id]
            continue
        team_n = norm_team(team)
        cands = [c for c in by_name.get(normalize_name(full), []) if c[0] not in used]
        if not cands:
            initial = normalize_name(first)[:1]
            cands = [
                c for c in by_last_team.get((normalize_name(last), team_n), [])
                if c[0] not in used and normalize_name(c[2])[:1] == initial
            ]
        if len(cands) > 1 and team_n:
            same_team = [c for c in cands if norm_team(c[4]) == team_n]
            cands = same_team or cands
        if len(cands) > 1 and age is not None:
            close = [c for c in cands if (a := _age_on(c[5], age_ref)) is not None and abs(a - age) <= 1]
            cands = close or cands
        if len(cands) > 1:
            active = [c for c in cands if c[6]]
            cands = active if len(active) == 1 else cands
        if len(cands) == 1:
            matches[nba_id] = cands[0][0]
            used.add(cands[0][0])
        elif not cands:
            unmatched.append(f"{full} ({team or '-'}, nba {nba_id})")
        else:
            ambiguous.append(f"{full} ({team or '-'}): {[c[0] for c in cands]}")

    with conn.cursor() as cur:
        cur.execute('UPDATE "Player" SET "nbaId" = NULL WHERE "nbaId" IS NOT NULL')
        cur.executemany(
            """UPDATE "Player" p SET "nbaId" = n."nbaId", "draftYear" = n."draftYear",
                 "draftRound" = n."draftRound", "draftPick" = n."draftNumber"
               FROM "NbaPlayer" n WHERE n."nbaId" = %s AND p."sleeperId" = %s""",
            [(nba_id, sid) for nba_id, sid in matches.items()],
        )
    conn.commit()
    return {"matched": len(matches), "unmatched": unmatched, "ambiguous": ambiguous}
