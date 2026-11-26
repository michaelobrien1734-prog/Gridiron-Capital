"""Primary positions from ESPN (the first position ESPN lists for a player).

ESPN's fantasy player feed gives defaultPositionId (1 PG, 2 SG, 3 SF, 4 PF, 5 C);
ESPN's athlete feed gives birthdates. Players are matched to Sleeper by
normalized name + birthdate, falling back to a unique name match.
"""

from __future__ import annotations

from collections import defaultdict

import psycopg
import requests

from .id_mapping import normalize_name

POSITIONS = {1: "PG", 2: "SG", 3: "SF", 4: "PF", 5: "C"}
HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; fastbreak-pipeline)"}


def _fetch(season_end_year: int):
    fantasy = requests.get(
        f"https://lm-api-reads.fantasy.espn.com/apis/v3/games/fba/seasons/{season_end_year}/players",
        params={"view": "players_wl"},
        headers={**HEADERS, "X-Fantasy-Filter": '{"filterActive":{"value":true}}'},
        timeout=60,
    )
    fantasy.raise_for_status()
    athletes = requests.get(
        "https://sports.core.api.espn.com/v3/sports/basketball/nba/athletes",
        params={"limit": 3000, "active": "true"},
        headers=HEADERS,
        timeout=60,
    )
    athletes.raise_for_status()
    dob = {int(a["id"]): (a.get("dateOfBirth") or "")[:10] for a in athletes.json().get("items", [])}
    out = []
    for p in fantasy.json():
        pos = POSITIONS.get(p.get("defaultPositionId"))
        if pos and p.get("fullName"):
            out.append((int(p["id"]), p["fullName"], pos, dob.get(int(p["id"]))))
    return out


def update_primary_positions(conn: psycopg.Connection, season: str) -> dict:
    espn = _fetch(int(season[:4]) + 1)
    with conn.cursor() as cur:
        cur.execute('SELECT "sleeperId","fullName","birthDate","active" FROM "Player"')
        sleeper = cur.fetchall()

    by_name_dob: dict[tuple, list] = defaultdict(list)
    by_name: dict[str, list] = defaultdict(list)
    for sid, full, birth, active in sleeper:
        key = normalize_name(full)
        by_name_dob[(key, birth.isoformat() if birth else None)].append(sid)
        by_name[key].append((sid, active))

    updates, unmatched = [], []
    used = set()
    for espn_id, name, pos, birth in espn:
        key = normalize_name(name)
        cands = [s for s in by_name_dob.get((key, birth), []) if s not in used]
        if len(cands) != 1:
            named = [s for s, active in by_name.get(key, []) if s not in used]
            active = [s for s, a in by_name.get(key, []) if a and s not in used]
            cands = named if len(named) == 1 else active if len(active) == 1 else []
        if len(cands) == 1:
            updates.append((pos, espn_id, cands[0]))
            used.add(cands[0])
        else:
            unmatched.append(name)

    with conn.cursor() as cur:
        cur.executemany('UPDATE "Player" SET "primaryPosition"=%s, "espnId"=%s WHERE "sleeperId"=%s', updates)
    conn.commit()
    return {"matched": len(updates), "unmatched": unmatched}
