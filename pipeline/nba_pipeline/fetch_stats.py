"""Fetch NBA data from stats.nba.com via nba_api and write it to Postgres."""

from __future__ import annotations

import math
import time
from datetime import date

import psycopg
from nba_api.stats.endpoints import draftcombinestats, leaguedashplayerstats, playergamelogs, playerindex

REQUEST_PAUSE_S = 1.5  # be polite to stats.nba.com
TIMEOUT_S = 60


def current_season(today: date | None = None) -> str:
    """NBA season string for a date; the season flips in October."""
    d = today or date.today()
    start = d.year if d.month >= 10 else d.year - 1
    return f"{start}-{str(start + 1)[-2:]}"


def previous_seasons(season: str, n: int) -> list[str]:
    start = int(season[:4])
    return [f"{y}-{str(y + 1)[-2:]}" for y in range(start - n, start)]


def _call(fn, retries: int = 3):
    for attempt in range(retries):
        try:
            result = fn()
            time.sleep(REQUEST_PAUSE_S)
            return result
        except Exception as exc:  # network flakiness is common on stats.nba.com
            if attempt == retries - 1:
                raise
            wait = 5 * (attempt + 1)
            print(f"  retrying in {wait}s after: {exc}")
            time.sleep(wait)


def _int(v) -> int | None:
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return None
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def _float(v) -> float | None:
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return None
    try:
        return float(v)
    except (TypeError, ValueError):  # blanks like '' in combine data
        return None


def _height_in(v) -> int | None:
    """'6-11' -> 83"""
    if not isinstance(v, str) or "-" not in v:
        return None
    ft, _, inch = v.partition("-")
    try:
        return int(ft) * 12 + int(inch)
    except ValueError:
        return None


def fetch_player_index(conn: psycopg.Connection, season: str) -> int:
    """All players ever (historical index): bio, size, draft info, current roster status."""
    df = _call(
        lambda: playerindex.PlayerIndex(season=season, historical_nullable="1", timeout=TIMEOUT_S).get_data_frames()[0]
    )
    rows = []
    for r in df.itertuples():
        on_roster = bool(_int(r.ROSTER_STATUS))
        rows.append((
            int(r.PERSON_ID), r.PLAYER_FIRST_NAME or "", r.PLAYER_LAST_NAME or "",
            f"{r.PLAYER_FIRST_NAME or ''} {r.PLAYER_LAST_NAME or ''}".strip(),
            (r.TEAM_ABBREVIATION or None) if on_roster else None, r.POSITION or None,
            _int(r.DRAFT_YEAR), _int(r.DRAFT_ROUND), _int(r.DRAFT_NUMBER),
            _int(r.FROM_YEAR), _int(r.TO_YEAR), _height_in(r.HEIGHT), _int(r.WEIGHT), on_roster,
        ))
    with conn.cursor() as cur:
        cur.executemany(
            """INSERT INTO "NbaPlayer" ("nbaId","firstName","lastName","fullName","team","position",
                 "draftYear","draftRound","draftNumber","fromYear","toYear","heightIn","weightLb","onRoster","updatedAt")
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,now())
               ON CONFLICT ("nbaId") DO UPDATE SET
                 "firstName"=EXCLUDED."firstName","lastName"=EXCLUDED."lastName","fullName"=EXCLUDED."fullName",
                 "team"=EXCLUDED."team","position"=EXCLUDED."position","draftYear"=EXCLUDED."draftYear",
                 "draftRound"=EXCLUDED."draftRound","draftNumber"=EXCLUDED."draftNumber",
                 "fromYear"=EXCLUDED."fromYear","toYear"=EXCLUDED."toYear","heightIn"=EXCLUDED."heightIn",
                 "weightLb"=EXCLUDED."weightLb","onRoster"=EXCLUDED."onRoster","updatedAt"=now()""",
            rows,
        )
    conn.commit()
    return sum(1 for r in rows if r[-1])


def _ensure_players(cur, frame) -> None:
    """Season stats can include players not in the current index (retired/waived)."""
    seen = {}
    for r in frame.itertuples():
        name = r.PLAYER_NAME if isinstance(r.PLAYER_NAME, str) else ""
        if name or int(r.PLAYER_ID) not in seen:
            seen[int(r.PLAYER_ID)] = name
    rows = []
    for pid, name in seen.items():
        first, _, last = (name or "").partition(" ")
        rows.append((pid, first, last, name or str(pid)))
    cur.executemany(
        """INSERT INTO "NbaPlayer" ("nbaId","firstName","lastName","fullName","updatedAt")
           VALUES (%s,%s,%s,%s,now()) ON CONFLICT ("nbaId") DO NOTHING""",
        rows,
    )


def fetch_games_started(conn: psycopg.Connection, season: str) -> int:
    """Games started per player (Starters split), stored on PlayerSeasonStats.gs."""
    df = _call(
        lambda: leaguedashplayerstats.LeagueDashPlayerStats(
            season=season, per_mode_detailed="Totals", starter_bench_nullable="Starters", timeout=TIMEOUT_S
        ).get_data_frames()[0]
    )
    with conn.cursor() as cur:
        cur.executemany(
            'UPDATE "PlayerSeasonStats" SET gs=%s WHERE "nbaId"=%s AND season=%s',
            [(int(r.GP), int(r.PLAYER_ID), season) for r in df.itertuples()],
        )
    conn.commit()
    return len(df)


def fetch_draft_combine(conn: psycopg.Connection, first_year: int, last_year: int) -> int:
    """NBA Draft Combine measurements; most recent measurement per player wins."""
    total = 0
    for year in range(first_year, last_year + 1):
        label = f"{year}-{str(year + 1)[-2:]}"
        try:
            df = _call(
                lambda: draftcombinestats.DraftCombineStats(season_all_time=label, timeout=TIMEOUT_S).get_data_frames()[0]
            )
        except Exception as exc:
            print(f"    combine {year}: skipped ({exc})")
            continue
        rows = [
            (
                int(r.PLAYER_ID), year, _float(r.HEIGHT_WO_SHOES), _float(r.WEIGHT), _float(r.WINGSPAN),
                _float(r.STANDING_REACH), _float(r.MAX_VERTICAL_LEAP), _float(r.LANE_AGILITY_TIME),
                _float(r.THREE_QUARTER_SPRINT),
            )
            for r in df.itertuples()
        ]
        with conn.cursor() as cur:
            cur.executemany(
                """INSERT INTO "DraftCombine" ("nbaId",season,"heightNoShoes",weight,wingspan,"standingReach",
                     "maxVertical","laneAgility",sprint) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
                   ON CONFLICT ("nbaId") DO UPDATE SET season=EXCLUDED.season,
                     "heightNoShoes"=COALESCE(EXCLUDED."heightNoShoes","DraftCombine"."heightNoShoes"),
                     weight=COALESCE(EXCLUDED.weight,"DraftCombine".weight),
                     wingspan=COALESCE(EXCLUDED.wingspan,"DraftCombine".wingspan),
                     "standingReach"=COALESCE(EXCLUDED."standingReach","DraftCombine"."standingReach"),
                     "maxVertical"=COALESCE(EXCLUDED."maxVertical","DraftCombine"."maxVertical"),
                     "laneAgility"=COALESCE(EXCLUDED."laneAgility","DraftCombine"."laneAgility"),
                     sprint=COALESCE(EXCLUDED.sprint,"DraftCombine".sprint)""",
                rows,
            )
        conn.commit()
        total += len(rows)
    return total


def combine_loaded(conn: psycopg.Connection) -> bool:
    with conn.cursor() as cur:
        cur.execute('SELECT 1 FROM "DraftCombine" LIMIT 1')
        return cur.fetchone() is not None


def fetch_season_stats(conn: psycopg.Connection, season: str) -> int:
    base = _call(
        lambda: leaguedashplayerstats.LeagueDashPlayerStats(
            season=season, per_mode_detailed="Totals", timeout=TIMEOUT_S
        ).get_data_frames()[0]
    )
    adv = _call(
        lambda: leaguedashplayerstats.LeagueDashPlayerStats(
            season=season, measure_type_detailed_defense="Advanced", timeout=TIMEOUT_S
        ).get_data_frames()[0]
    )
    adv_by_id = {int(r.PLAYER_ID): (_float(r.TS_PCT), _float(r.USG_PCT)) for r in adv.itertuples()}

    rows = []
    for r in base.itertuples():
        pid = int(r.PLAYER_ID)
        ts, usg = adv_by_id.get(pid, (None, None))
        rows.append((
            pid, season, r.TEAM_ABBREVIATION, _int(r.AGE), int(r.GP), float(r.MIN),
            int(r.FGM), int(r.FGA), int(r.FG3M), int(r.FG3A), int(r.FTM), int(r.FTA),
            int(r.OREB), int(r.DREB), int(r.REB), int(r.AST), int(r.STL), int(r.BLK),
            int(r.TOV), int(r.PF), int(r.PTS), int(r.DD2), int(r.TD3), ts, usg,
        ))
    with conn.cursor() as cur:
        _ensure_players(cur, base)
        cur.execute('DELETE FROM "PlayerSeasonStats" WHERE season=%s', (season,))
        cur.executemany(
            """INSERT INTO "PlayerSeasonStats" ("nbaId","season","team","age","gp","min","fgm","fga","fg3m",
                 "fg3a","ftm","fta","oreb","dreb","reb","ast","stl","blk","tov","pf","pts","dd2","td3",
                 "tsPct","usgPct")
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            rows,
        )
    conn.commit()
    return len(rows)


GAME_COLS = ("nbaId", "gameId", "season", "gameDate", "team", "matchup", "wl", "min", "fgm", "fga",
             "fg3m", "fg3a", "ftm", "fta", "oreb", "dreb", "reb", "ast", "stl", "blk", "tov", "pf",
             "pts", "dd2", "td3")


def fetch_game_logs(conn: psycopg.Connection, season: str) -> int:
    df = _call(
        lambda: playergamelogs.PlayerGameLogs(
            season_nullable=season, season_type_nullable="Regular Season", timeout=TIMEOUT_S
        ).get_data_frames()[0]
    )
    with conn.cursor() as cur:
        _ensure_players(cur, df)
        cur.execute('DELETE FROM "PlayerGameLog" WHERE season=%s', (season,))
        cols = ",".join(f'"{c}"' for c in GAME_COLS)
        rows = [
            (
                int(r.PLAYER_ID), str(r.GAME_ID), season, str(r.GAME_DATE)[:10], r.TEAM_ABBREVIATION,
                r.MATCHUP, r.WL if isinstance(r.WL, str) else None, float(r.MIN or 0),
                int(r.FGM), int(r.FGA), int(r.FG3M), int(r.FG3A), int(r.FTM), int(r.FTA),
                int(r.OREB), int(r.DREB), int(r.REB), int(r.AST), int(r.STL), int(r.BLK),
                int(r.TOV), int(r.PF), int(r.PTS), int(r.DD2), int(r.TD3),
            )
            for r in df.itertuples()
        ]
        # Multi-row INSERTs (COPY isn't supported by every Postgres host, e.g. the local dev server).
        batch = 500
        row_ph = "(" + ",".join(["%s"] * len(GAME_COLS)) + ")"
        for i in range(0, len(rows), batch):
            chunk = rows[i : i + batch]
            cur.execute(
                f'INSERT INTO "PlayerGameLog" ({cols}) VALUES {",".join([row_ph] * len(chunk))} '
                "ON CONFLICT DO NOTHING",
                [v for row in chunk for v in row],
            )
    conn.commit()
    return len(df)


def stats_loaded(conn: psycopg.Connection, season: str) -> bool:
    with conn.cursor() as cur:
        cur.execute('SELECT 1 FROM "PlayerSeasonStats" WHERE season=%s LIMIT 1', (season,))
        return cur.fetchone() is not None


def season_loaded(conn: psycopg.Connection, season: str) -> bool:
    with conn.cursor() as cur:
        cur.execute('SELECT 1 FROM "PlayerGameLog" WHERE season=%s LIMIT 1', (season,))
        has_logs = cur.fetchone() is not None
        cur.execute('SELECT 1 FROM "PlayerSeasonStats" WHERE season=%s LIMIT 1', (season,))
        return has_logs and cur.fetchone() is not None
