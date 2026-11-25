"""Daily NBA stats job.

    py -m nba_pipeline.run_daily            # from the pipeline/ folder
    py -m nba_pipeline.run_daily --full     # also re-fetch past seasons

Fetched once (then skipped): historical season stats back to HISTORY_START (for
the comparable-player engine), recent-season game logs, draft combine data.
Refreshed every run: player index, current-season stats + game logs + games
started, ID mapping, ESPN primary positions.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone

from .db import connect
from .espn_positions import update_primary_positions
from .fetch_stats import (
    combine_loaded,
    current_season,
    fetch_draft_combine,
    fetch_game_logs,
    fetch_games_started,
    fetch_player_index,
    fetch_season_stats,
    previous_seasons,
    season_loaded,
    stats_loaded,
)
from .id_mapping import map_ids
from .schedule import fetch_schedule

GAME_LOG_SEASONS = 3  # last 3 completed seasons + current get full box scores
HISTORY_START = 2000  # season stats (totals + advanced) from 2000-01 for player comps
COMBINE_START = 2000


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--full", action="store_true", help="re-fetch past seasons too")
    args = parser.parse_args()

    season = current_season()
    start = int(season[:4])
    recent = previous_seasons(season, GAME_LOG_SEASONS) + [season]
    history = [f"{y}-{str(y + 1)[-2:]}" for y in range(HISTORY_START, start - GAME_LOG_SEASONS)]
    print(f"NBA pipeline: current {season}; box scores {recent[0]}..{season}; history from {history[0]}")

    with connect() as conn:
        n = fetch_player_index(conn, season)
        print(f"  player index: {n} on rosters")
        print(f"  schedule: {fetch_schedule(conn, season)} regular-season games")

        for s in history:
            if not args.full and stats_loaded(conn, s):
                continue
            print(f"  {s}: {fetch_season_stats(conn, s)} player seasons (history)")

        for s in recent:
            if s != season and not args.full and season_loaded(conn, s):
                continue
            stats = fetch_season_stats(conn, s)
            logs = fetch_game_logs(conn, s)
            print(f"  {s}: {stats} player seasons, {logs} game logs")
        # Games started: how teams are using players now (current + last season).
        for s in recent[-2:]:
            fetch_games_started(conn, s)
        print("  games started: updated")

        if args.full or not combine_loaded(conn):
            print(f"  draft combine: {fetch_draft_combine(conn, COMBINE_START, start)} measurements")

        result = map_ids(conn, season, recent[0])
        print(f"  id mapping: {result['matched']} matched, {len(result['unmatched'])} unmatched, "
              f"{len(result['ambiguous'])} ambiguous")
        for line in result["unmatched"][:25]:
            print(f"    unmatched: {line}")
        for line in result["ambiguous"]:
            print(f"    ambiguous: {line}")

        try:
            pos = update_primary_positions(conn, season)
            print(f"  ESPN primary positions: {pos['matched']} matched, {len(pos['unmatched'])} unmatched")
        except Exception as exc:  # ESPN is optional; Sleeper position is the fallback
            print(f"  ESPN primary positions: skipped ({exc})")

        detail = f"{result['matched']} mapped; seasons {recent[0]}..{season}"
        with conn.cursor() as cur:
            cur.execute(
                """INSERT INTO "SyncLog" (key, "lastRunAt", status, detail) VALUES ('nba_stats', %s, 'ok', %s)
                   ON CONFLICT (key) DO UPDATE SET "lastRunAt"=EXCLUDED."lastRunAt", status='ok',
                   detail=EXCLUDED.detail""",
                (datetime.now(timezone.utc), detail),
            )
        conn.commit()
    print("done")


if __name__ == "__main__":
    main()
