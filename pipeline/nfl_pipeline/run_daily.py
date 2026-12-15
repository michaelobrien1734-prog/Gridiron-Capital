"""Daily NFL stats job.

    py -m nfl_pipeline.run_daily            # from the pipeline/ folder
    py -m nfl_pipeline.run_daily --full     # also re-fetch past seasons

Fetched once (then skipped): game logs for seasons back to HISTORY_START (snap counts link from
2013), used by the comparable-player engine. Refreshed every run: player bios, combine, schedule,
the current and previous season's game logs, season totals, ID mapping.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone

from .db import connect
from .fetch_stats import (
    current_season,
    fetch_combine,
    fetch_players,
    fetch_schedule,
    fetch_season,
    rebuild_season_stats,
    season_loaded,
)
from .id_mapping import map_ids

HISTORY_START = 2013  # first season whose snap counts link to players


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--full", action="store_true", help="re-fetch past seasons too")
    args = parser.parse_args()

    season = current_season()
    start = int(season)
    seasons = [str(y) for y in range(HISTORY_START, start + 1)]
    print(f"NFL pipeline: current {season}; game logs {seasons[0]}..{season}")

    with connect() as conn:
        pfr_map = fetch_players(conn)
        print(f"  players: {len(pfr_map)} with PFR ids")
        print(f"  schedule: {fetch_schedule(conn, HISTORY_START)} games")
        print(f"  combine: {fetch_combine(conn, pfr_map)} measurements")

        for s in seasons:
            refresh = args.full or int(s) >= start - 1 or not season_loaded(conn, s)
            if not refresh:
                continue
            logs = fetch_season(conn, s, pfr_map)
            totals = rebuild_season_stats(conn, s)
            print(f"  {s}: {logs} game logs, {totals} player seasons")

        result = map_ids(conn)
        print(f"  id mapping: {result['matched']} matched, {len(result['unmatched'])} active unmatched, "
              f"{len(result['ambiguous'])} ambiguous")
        for line in result["unmatched"][:25]:
            print(f"    unmatched: {line}")
        for line in result["ambiguous"]:
            print(f"    ambiguous: {line}")

        detail = f"{result['matched']} mapped; seasons {seasons[0]}..{season}"
        with conn.cursor() as cur:
            cur.execute(
                """INSERT INTO "SyncLog" (key, "lastRunAt", status, detail) VALUES ('nfl_stats', %s, 'ok', %s)
                   ON CONFLICT (key) DO UPDATE SET "lastRunAt"=EXCLUDED."lastRunAt", status='ok',
                   detail=EXCLUDED.detail""",
                (datetime.now(timezone.utc), detail),
            )
        conn.commit()
    print("done")


if __name__ == "__main__":
    main()
