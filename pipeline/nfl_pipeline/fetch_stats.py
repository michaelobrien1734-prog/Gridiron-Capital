"""Fetch NFL data from nflverse (free, public CSV releases on GitHub) and write it to Postgres.

Sources (https://github.com/nflverse/nflverse-data/releases):
  players/players.csv                       bio, draft info, IDs (gsis, pfr, espn)
  stats_player/stats_player_week_YYYY.csv   weekly box scores
  snap_counts/snap_counts_YYYY.csv          weekly offensive snaps (PFR; 2012+)
  combine/combine.csv                       Scouting Combine measurements
and the schedule from https://github.com/nflverse/nfldata (games.csv).
"""

from __future__ import annotations

import csv
import io
import time
from datetime import date

import psycopg
import requests

RELEASES = "https://github.com/nflverse/nflverse-data/releases/download"
GAMES_URL = "https://github.com/nflverse/nfldata/raw/master/data/games.csv"
TIMEOUT_S = 120
SKILL = {"QB", "RB", "WR", "TE", "FB"}
# nflverse team codes that changed; Sleeper uses the current ones.
TEAM_ALIASES = {"LA": "LAR", "OAK": "LV", "SD": "LAC", "STL": "LAR", "JAC": "JAX", "WSH": "WAS"}


def current_season(today: date | None = None) -> str:
    """NFL season label for a date (the year it kicks off). Flips on March 1, the new league year."""
    d = today or date.today()
    return str(d.year if d.month >= 3 else d.year - 1)


def team(code: str | None) -> str | None:
    if not code:
        return None
    return TEAM_ALIASES.get(code, code)


def position(pos: str | None) -> str | None:
    if not pos:
        return None
    return "RB" if pos == "FB" else pos


def download_csv(url: str, retries: int = 3) -> list[dict]:
    for attempt in range(retries):
        try:
            res = requests.get(url, timeout=TIMEOUT_S)
            if res.status_code == 404:
                return []
            res.raise_for_status()
            return list(csv.DictReader(io.StringIO(res.content.decode("utf-8-sig"))))
        except requests.RequestException as exc:
            if attempt == retries - 1:
                raise
            print(f"  retrying {url} after: {exc}")
            time.sleep(5 * (attempt + 1))
    return []


def _int(v) -> int | None:
    if v is None or v == "" or v == "NA":
        return None
    try:
        return int(float(v))
    except ValueError:
        return None


def _float(v) -> float | None:
    if v is None or v == "" or v == "NA":
        return None
    try:
        return float(v)
    except ValueError:
        return None


def _n(v) -> int:
    return _int(v) or 0


def _height_in(v) -> int | None:
    """'6-1' -> 73, or plain inches."""
    if not v:
        return None
    if "-" in v:
        ft, _, inch = v.partition("-")
        try:
            return int(ft) * 12 + int(inch)
        except ValueError:
            return None
    return _int(v)


# ---------- players ----------

def fetch_players(conn: psycopg.Connection) -> dict[str, str]:
    """Write NflPlayer for offensive skill players. Returns pfr_id -> gsis_id for every player."""
    rows = download_csv(f"{RELEASES}/players/players.csv")
    pfr_map: dict[str, str] = {}
    out = []
    for r in rows:
        gsis = (r.get("gsis_id") or "").strip()
        if not gsis:
            continue
        if r.get("pfr_id"):
            pfr_map[r["pfr_id"]] = gsis
        pos = position(r.get("position"))
        if pos not in {"QB", "RB", "WR", "TE"}:
            continue
        birth = r.get("birth_date") or None
        out.append((
            gsis, r.get("pfr_id") or None, _int(r.get("espn_id")),
            r.get("first_name") or r.get("common_first_name") or "", r.get("last_name") or "",
            r.get("display_name") or f"{r.get('first_name', '')} {r.get('last_name', '')}".strip(),
            team(r.get("latest_team")), pos, birth if birth and len(birth) == 10 else None,
            _int(r.get("draft_year")), _int(r.get("draft_round")), _int(r.get("draft_pick")),
            _int(r.get("rookie_season")), _int(r.get("last_season")),
            _int(r.get("height")), _int(r.get("weight")), r.get("headshot") or None, r.get("college_name") or None,
        ))
    with conn.cursor() as cur:
        cur.executemany(
            """INSERT INTO "NflPlayer" ("gsisId","pfrId","espnId","firstName","lastName","fullName","team","position",
                 "birthDate","draftYear","draftRound","draftPick","rookieSeason","lastSeason","heightIn","weightLb",
                 "headshot","college","updatedAt")
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s, now())
               ON CONFLICT ("gsisId") DO UPDATE SET "pfrId"=EXCLUDED."pfrId","espnId"=EXCLUDED."espnId",
                 "firstName"=EXCLUDED."firstName","lastName"=EXCLUDED."lastName","fullName"=EXCLUDED."fullName",
                 "team"=EXCLUDED."team","position"=EXCLUDED."position","birthDate"=EXCLUDED."birthDate",
                 "draftYear"=EXCLUDED."draftYear","draftRound"=EXCLUDED."draftRound","draftPick"=EXCLUDED."draftPick",
                 "rookieSeason"=EXCLUDED."rookieSeason","lastSeason"=EXCLUDED."lastSeason","heightIn"=EXCLUDED."heightIn",
                 "weightLb"=EXCLUDED."weightLb","headshot"=EXCLUDED."headshot","college"=EXCLUDED."college","updatedAt"=now()""",
            out,
        )
    conn.commit()
    return pfr_map


# ---------- combine ----------

def fetch_combine(conn: psycopg.Connection, pfr_map: dict[str, str]) -> int:
    rows = download_csv(f"{RELEASES}/combine/combine.csv")
    out = {}
    for r in rows:
        gsis = pfr_map.get(r.get("pfr_id") or "")
        if not gsis:
            continue
        out[gsis] = (
            gsis, _int(r.get("season")) or 0, _height_in(r.get("ht")), _float(r.get("wt")), _float(r.get("forty")),
            _float(r.get("vertical")), _float(r.get("broad_jump")), _float(r.get("cone")), _float(r.get("shuttle")),
            _int(r.get("bench")),
        )
    with conn.cursor() as cur:
        cur.execute('DELETE FROM "DraftCombine"')
        cur.executemany(
            """INSERT INTO "DraftCombine" ("gsisId",season,"heightIn",weight,forty,vertical,"broadJump",cone,shuttle,bench)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            list(out.values()),
        )
    conn.commit()
    return len(out)


# ---------- schedule ----------

def fetch_schedule(conn: psycopg.Connection, first_season: int) -> int:
    rows = download_csv(GAMES_URL)
    out = []
    for r in rows:
        season = _int(r.get("season"))
        if season is None or season < first_season:
            continue
        out.append((
            r["game_id"], str(season), r.get("game_type") or "REG", _n(r.get("week")), r["gameday"],
            team(r.get("home_team")), team(r.get("away_team")), _int(r.get("home_score")), _int(r.get("away_score")),
        ))
    with conn.cursor() as cur:
        cur.executemany(
            """INSERT INTO "NflGame" ("gameId",season,"gameType",week,"gameDate",home,away,"homeScore","awayScore")
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
               ON CONFLICT ("gameId") DO UPDATE SET "gameType"=EXCLUDED."gameType",week=EXCLUDED.week,
                 "gameDate"=EXCLUDED."gameDate",home=EXCLUDED.home,away=EXCLUDED.away,
                 "homeScore"=EXCLUDED."homeScore","awayScore"=EXCLUDED."awayScore" """,
            out,
        )
    conn.commit()
    return len(out)


def game_dates(conn: psycopg.Connection, season: str) -> dict[str, date]:
    with conn.cursor() as cur:
        cur.execute('SELECT "gameId","gameDate" FROM "NflGame" WHERE season = %s', (season,))
        return dict(cur.fetchall())


# ---------- weekly box scores + snaps ----------

STAT_COLS = [
    # (db column, nflverse column)
    ("passAtt", "attempts"), ("passCmp", "completions"), ("passYds", "passing_yards"), ("passTd", "passing_tds"),
    ("passInt", "passing_interceptions"), ("pass2pt", "passing_2pt_conversions"), ("sacks", "sacks_suffered"),
    ("passFd", "passing_first_downs"), ("rushAtt", "carries"), ("rushYds", "rushing_yards"), ("rushTd", "rushing_tds"),
    ("rush2pt", "rushing_2pt_conversions"), ("rushFd", "rushing_first_downs"), ("rush40", "rushing_40"),
    ("targets", "targets"), ("rec", "receptions"), ("recYds", "receiving_yards"), ("recTd", "receiving_tds"),
    ("rec2pt", "receiving_2pt_conversions"), ("recFd", "receiving_first_downs"), ("rec40", "receiving_40"),
    ("fum", "fumbles_total"), ("fumLost", "fumbles_lost_total"), ("stTd", "special_teams_tds"),
    ("airYards", "receiving_air_yards"),
]


def fetch_season(conn: psycopg.Connection, season: str, pfr_map: dict[str, str]) -> int:
    """Replace one season's skill-player game logs (box score + snap share)."""
    stats = download_csv(f"{RELEASES}/stats_player/stats_player_week_{season}.csv")
    snaps = download_csv(f"{RELEASES}/snap_counts/snap_counts_{season}.csv")
    dates = game_dates(conn, season)

    snap_by: dict[tuple[str, str], tuple[int, float]] = {}
    snap_meta: dict[tuple[str, str], dict] = {}
    for r in snaps:
        if r.get("game_type") not in (None, "", "REG"):
            continue
        gsis = pfr_map.get(r.get("pfr_player_id") or "")
        if not gsis:
            continue
        key = (gsis, r["game_id"])
        snap_by[key] = (_n(r.get("offense_snaps")), _float(r.get("offense_pct")) or 0.0)
        snap_meta[key] = r

    logs: dict[tuple[str, str], list] = {}
    for r in stats:
        if r.get("season_type") != "REG":
            continue
        gsis = r.get("player_id")
        pos = position(r.get("position"))
        if not gsis or pos not in {"QB", "RB", "WR", "TE"}:
            continue
        gid = r["game_id"]
        if gid not in dates:
            continue
        sn = snap_by.get((gsis, gid))
        vals = [_n(r.get(c)) for _, c in STAT_COLS]
        logs[(gsis, gid)] = [
            gsis, gid, season, _n(r.get("week")), dates[gid], team(r.get("team")), team(r.get("opponent_team")), pos,
            sn[0] if sn else None, sn[1] if sn else None, *vals,
        ]
    # Players who were on the field but recorded no stats still played the game.
    for key, (off, pct) in snap_by.items():
        if key in logs or off <= 0:
            continue
        m = snap_meta[key]
        pos = position(m.get("position"))
        if pos not in {"QB", "RB", "WR", "TE"} or key[1] not in dates:
            continue
        logs[key] = [
            key[0], key[1], season, _n(m.get("week")), dates[key[1]], team(m.get("team")), team(m.get("opponent")), pos,
            off, pct, *([0] * len(STAT_COLS)),
        ]

    cols = ["gsisId", "gameId", "season", "week", "gameDate", "team", "opponent", "position", "offSnaps", "snapPct"] + [
        c for c, _ in STAT_COLS
    ]
    with conn.cursor() as cur:
        cur.execute('DELETE FROM "PlayerGameLog" WHERE season = %s', (season,))
        cur.executemany(
            f"""INSERT INTO "PlayerGameLog" ({",".join(f'"{c}"' for c in cols)})
                VALUES ({",".join(["%s"] * len(cols))})""",
            list(logs.values()),
        )
    conn.commit()
    return len(logs)


def season_loaded(conn: psycopg.Connection, season: str) -> bool:
    with conn.cursor() as cur:
        cur.execute('SELECT 1 FROM "PlayerGameLog" WHERE season = %s LIMIT 1', (season,))
        return cur.fetchone() is not None


def rebuild_season_stats(conn: psycopg.Connection, season: str) -> int:
    """Season totals from game logs. Age = age on Sept 1 of the season. Team = team of most games."""
    with conn.cursor() as cur:
        cur.execute('DELETE FROM "PlayerSeasonStats" WHERE season = %s', (season,))
        cur.execute(
            """
            WITH team_tgt AS (
              SELECT team, SUM(targets) AS t FROM "PlayerGameLog" WHERE season = %(s)s GROUP BY team
            ), main_team AS (
              SELECT DISTINCT ON ("gsisId") "gsisId", team, position FROM (
                SELECT "gsisId", team, position, COUNT(*) n, MAX(week) w FROM "PlayerGameLog"
                WHERE season = %(s)s GROUP BY "gsisId", team, position) x
              ORDER BY "gsisId", n DESC, w DESC
            )
            INSERT INTO "PlayerSeasonStats" ("gsisId",season,team,position,age,gp,"snapGames","snapGp","passAtt","passCmp",
              "passYds","passTd","passInt",sacks,"rushAtt","rushYds","rushTd",targets,rec,"recYds","recTd","fumLost",
              "airYards","targetShare")
            SELECT g."gsisId", %(s)s, mt.team, mt.position,
                   CASE WHEN p."birthDate" IS NULL THEN NULL
                        ELSE DATE_PART('year', AGE(make_date(%(y)s, 9, 1), p."birthDate"))::int END,
                   COUNT(*)::int, SUM(g."snapPct"), COUNT(g."snapPct")::int,
                   SUM(g."passAtt"), SUM(g."passCmp"), SUM(g."passYds"), SUM(g."passTd"), SUM(g."passInt"), SUM(g.sacks),
                   SUM(g."rushAtt"), SUM(g."rushYds"), SUM(g."rushTd"), SUM(g.targets), SUM(g.rec), SUM(g."recYds"),
                   SUM(g."recTd"), SUM(g."fumLost"), SUM(g."airYards"),
                   SUM(g.targets)::float8 / NULLIF(MAX(tt.t), 0)
            FROM "PlayerGameLog" g
            JOIN main_team mt ON mt."gsisId" = g."gsisId"
            LEFT JOIN team_tgt tt ON tt.team = mt.team
            LEFT JOIN "NflPlayer" p ON p."gsisId" = g."gsisId"
            WHERE g.season = %(s)s
            GROUP BY g."gsisId", mt.team, mt.position, p."birthDate"
            """,
            {"s": season, "y": int(season)},
        )
        n = cur.rowcount
    conn.commit()
    return n
