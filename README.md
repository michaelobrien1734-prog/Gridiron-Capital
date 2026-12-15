# The Gridiron Capital

Dynasty fantasy football analytics for Sleeper NFL leagues (plus ESPN, Yahoo and Fantrax imports):
league import, a top-400 dynasty board in 1QB and superflex, player pages with five-year projections,
power rankings, draft pick values, a trade calculator and in-season tools. Values come from our own
model built on public box scores and snap counts. We never scrape or copy another site's rankings.

This app was ported from the Fastbreak Fantasy (NBA) app and lives in its own folder with its own
database, so the two can't affect each other.

**Tools:** Schedule Advantage, Injury Impact, Breakout Detector, Dynasty Stock Market, Draft Pick
Predictor, Championship Simulator, Rivalry Tracker, Hall of Fame.

**Not modeled:** kickers, team defenses and IDP. Their scoring settings are skipped without error, and
those players have no values.

## Stack

- Next.js 16 (App Router, Cache Components) + TypeScript + Tailwind CSS 4
- PostgreSQL via Prisma 7 (`@prisma/adapter-pg`)
- Python stats pipeline (`pipeline/nfl_pipeline`) reading nflverse data
- Vercel for hosting, plus a Vercel Cron job for the daily player sync

## Setup

Requirements: Node 20.9+ and Python 3.11+.

```bash
npm install                          # also runs `prisma generate`
cp .env.example .env                 # then set DATABASE_URL if not using the local DB
npm run db:start                     # free local Postgres on port 5434 (stop with npm run db:stop)
npx prisma migrate deploy            # create tables

# Python stats pipeline (one time)
cd pipeline
py -m venv .venv                     # macOS/Linux: python3 -m venv .venv
.venv/Scripts/pip install -r requirements.txt   # macOS/Linux: .venv/bin/pip
cd ..

npm run daily                        # pull NFL stats + compute values (a few minutes the first time)
npm run dev -- -p 3001               # http://localhost:3001 (3000 is the NBA app)
```

The local database is `gridiron` on port 5434 (the NBA app uses `hardwood` on 5433).

### Environment variables

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string |
| `PG_POOL_MAX` | Connection pool size |
| `CRON_SECRET` | Bearer token required by `/api/cron/*` (Vercel Cron sends it automatically) |
| `NEXT_PUBLIC_SITE_URL` | Public address, used for canonical links, the sitemap and robots.txt |
| `ESPN_S2`, `ESPN_SWID` | Optional: cookies for importing private ESPN leagues |
| `YAHOO_CLIENT_ID`, `YAHOO_CLIENT_SECRET` | Optional: Yahoo import (see below) |

The site name is in `src/lib/site.ts` (plus the wordmark in `src/components/Logo.tsx`).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js |
| `npm test` | Vitest unit tests |
| `npm run typecheck` | Generate route types and run `tsc` |
| `npm run db:start` / `db:stop` | Start or stop the local Postgres |
| `npm run daily` | Python stats pipeline, then the value model (writes today's snapshot) |
| `npm run model:run -- --top 50 [--profile default-sf]` | Recompute values only and print the top N |
| `npm run league:import -- <id>` | Import or refresh a league from the CLI |
| `npm run players:sync` | Force-refresh the Sleeper player cache |
| `npm run model:backfill -- [from] [to]` | Rebuild missing daily value snapshots (default: from week 1) |
| `npm run verify:sleeper -- <leagueId> [username]` | Check every Sleeper NFL endpoint we use |

## Data (`pipeline/nfl_pipeline`)

`run_daily.py` writes everything to Postgres. Past seasons load once; the current and previous season
refresh every run.

- **nflverse players** (`players.csv`): names, birthdates, height/weight, draft year/round/pick, ids.
- **nflverse weekly stats** + **snap counts**, joined into one row per player-game (`PlayerGameLog`),
  regular season only, every season since 2013 (2012 snap counts don't link to players). Fullbacks count as RBs.
- **nflverse combine** (40 time, size), **nfldata schedule** (`NflGame`: weeks, byes, scores).
- **Season totals** (`PlayerSeasonStats`) are aggregated in SQL, with age at Sept 1 and target share.
- **ID mapping** (Sleeper to nflverse gsis id): manual override (`PlayerIdOverride`) → Sleeper's own
  `gsis_id` → DynastyProcess id map → ESPN id → name + position + birthdate/team.
- The **Sleeper player list** (`/players/nfl`) is cached in the `Player` table (injury status, depth chart).

Seasons are labeled by the year they start ("2026"). The label flips on March 1. Rookie picks are for
the next draft: from May on that's next year's draft.

## Model (`src/lib/model`, every constant in `src/config/model.ts`)

Production is split into **rate × role**:

- **Rate:** fantasy points per full game of snaps, computed from the snaps actually played. The last
  two seasons are weighted 65/35 and shrunk toward a prior (400 pseudo snap-games).
- **Role:** typical (median) share of offensive snaps per game. The median is used so games a player
  left hurt don't look like a smaller role. Missed time counts toward availability instead.
  - Players who haven't played use their Sleeper depth chart slot.
  - QBs: a healthy QB listed #2 or lower gets a backup's snap share, and the listed starter gets at
    least 95%. A hurt starter listed #1-2 keeps his own role.
  - Free agents get no more than a backup's role until someone signs them.
- **Y2-Y5:** comparable players at the **same position** (age, size, 40 time, draft slot, per-snap
  production, volume, efficiency, target share, aDOT) show how rate and snap share moved. That is
  blended with a per-position age curve (running backs decline earliest, quarterbacks last).
  Teammates ahead on the depth chart slow snap growth (positional logjam).
- **Value:** points over a replacement-level starter at each position, × availability, weighted
  1 / .85 / .7 / .55 / .45, plus longevity credit for prime years left past Y5 (prime ends at QB 35,
  RB 27, WR 30, TE 30). Y1 is the rest of this season, and its weight shrinks to 25% as the season is played.
- **Replacement level** comes from the lineup. Every team fills its starters with the best available
  players (dedicated slots first, then flexes), pushed a little deeper for benches
  (`formats.replacementDepth`: QB 1.5, RB 1.25, WR 1.2, TE 1.25).
- **Profiles:** `default` (12-team 1QB full PPR), `default-sf` (superflex), plus one per imported
  league with its own scoring, lineup and team count.
- **Tuning:** QB values in superflex are deliberately a bit more conservative than the trade market.
  To raise them, lower `formats.replacementDepth.QB`.

## Tools

- **Schedule Advantage:** NFL weeks, byes and matchups.
  - Matchup multiplier = FP a defense allows per game to a position ÷ the league average, shrunk
    toward 1.0 (4 pseudo-games). Last season's defenses count early on and fade out by week 8.
  - With a league: your matchup vs your opponent, waiver pickups that beat a starter, your lineup
    by week (bye holes included), and the fantasy playoff schedule.
- **Championship Simulator:** each team's week = its best lineup of projected FP/G × chance he plays
  × matchup. Players on bye score 0. The current week adds points already scored to the games not yet
  played. 10,000 seasons, with variance measured from the league's completed weeks.
- **Injury Impact:** who's hurt, and who gets the snaps.
  - Observed: teammates at the same position group (WR/TE share; RB and QB stay within position)
    compared with and without the injured player.
  - Depth chart: the next healthy players at his position split 70/20/10% of his snap share.
- **Breakout Detector:** last 2/4/6 weeks vs before. Scored on snap share (30), FP/G (30), touches +
  targets (20), production per snap (10) and snaps freed by injured teammates (10).
- **Dynasty Stock Market:** daily value history, move drivers (per-snap production, snap share,
  injury, long-term outlook) and buy-low / sell-high signals.

## ESPN, Yahoo and Fantrax leagues

The home page import form has Sleeper / ESPN / Yahoo / Fantrax tabs (league ID or web address).

- **ESPN** (`src/lib/espn/league.ts`): imported as redraft. Reads ESPN's unofficial football feed
  (`games/ffl`), and the league must be viewable to the public (or set `ESPN_S2` / `ESPN_SWID`).
  Scoring stat ids and lineup slots are mapped to Sleeper keys.
- **Yahoo** (`src/lib/yahoo/`): imported as redraft. One-time setup:
  1. Create an app at https://developer.yahoo.com/apps/create: Installed Application, redirect URI
     `oob`, permission Fantasy Sports → Read.
  2. Put its keys in `.env` and restart.
  3. On the Yahoo tab, sign in and paste back the code. Your NFL leagues are then listed.

  The token is saved only in `.data/yahoo-token.json` (git-ignored).
- **Fantrax** (`src/lib/fantrax/league.ts`): public feed with rosters, standings and traded picks, but
  no scoring and no schedule. Values use default scoring, and the simulator has no odds.
- The ESPN, Yahoo and Fantrax stat-id and slot mappings follow those sites' published football
  settings but haven't been tested against a real league yet. Check the first import of each.

## Project layout

```
prisma/                 schema + migrations
pipeline/nfl_pipeline/  Python nflverse pipeline
src/app/                pages and API route handlers
src/config/model.ts     every model weight/constant
src/lib/sleeper/        typed Sleeper NFL client, players cache
src/lib/league/         import, scoring labels, roster slots, pick grid, page queries
src/lib/model/          projection, comps, formats/replacement, rankings, insights, scoring → SQL, runner
src/lib/values/         read queries for rankings / player / league pages
src/lib/trade/          trade evaluation
src/lib/schedule/       NFL weeks, byes, matchup multipliers, weekly lineup optimizer
src/lib/injuries/       with/without splits, depth-chart beneficiaries
src/lib/breakouts/      breakout score
src/lib/market/         stock prices, move drivers, buy/sell signals
src/lib/sim/            Monte Carlo season + playoff simulator
src/lib/picks/          pick slot distributions and value predictions
src/lib/history/        head-to-head games, rivalries, Hall of Fame
src/components/         UI components
tests/                  Vitest unit tests
```
