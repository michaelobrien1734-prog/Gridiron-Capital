"""NBA regular-season schedule (nba_api ScheduleLeagueV2) -> NbaGame. Refreshed every run."""

from __future__ import annotations

from datetime import datetime

import psycopg
from nba_api.stats.endpoints import scheduleleaguev2

from .fetch_stats import TIMEOUT_S, _call, _int


def fetch_schedule(conn: psycopg.Connection, season: str) -> int:
    df = _call(lambda: scheduleleaguev2.ScheduleLeagueV2(season=season, timeout=TIMEOUT_S).get_data_frames()[0])
    reg = df[df.gameId.astype(str).str.startswith("002")]  # regular season only
    rows = []
    for r in reg.itertuples():
        home = getattr(r, "homeTeam_teamTricode", None)
        away = getattr(r, "awayTeam_teamTricode", None)
        if not home or not away:  # TBD games (e.g. NBA Cup knockouts not yet set)
            continue
        date = datetime.strptime(str(r.gameDate)[:10], "%m/%d/%Y").date()
        rows.append((
            str(r.gameId), season, date, home, away, _int(r.gameStatus) or 1,
            _int(getattr(r, "homeTeam_score", None)), _int(getattr(r, "awayTeam_score", None)),
        ))
    with conn.cursor() as cur:
        cur.execute('DELETE FROM "NbaGame" WHERE season=%s', (season,))
        cur.executemany(
            """INSERT INTO "NbaGame" ("gameId",season,"gameDate",home,away,status,"homeScore","awayScore")
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s)""",
            rows,
        )
    conn.commit()
    return len(rows)
