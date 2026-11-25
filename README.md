# Full Court Fantasy

Dynasty fantasy basketball analytics for Sleeper NBA leagues: league import, 1–450 dynasty rankings,
player pages, power rankings, pick values and a trade calculator. All values come from our own model.
We never scrape or copy another site's rankings.

**Status:** Core app plus tools: Schedule Advantage, Injury Impact, Breakout Detector, Dynasty Stock Market, Draft Pick Predictor, Championship Simulator, Rivalry Tracker, Hall of Fame. Next: the AI assistant (needs an LLM API key).

## Stack

- Next.js 16 (App Router, Cache Components) + TypeScript + Tailwind CSS 4
- PostgreSQL via Prisma 7 (`@prisma/adapter-pg`)
- Python + `nba_api` stats pipeline (Phase 2)
- Vercel for hosting, plus a Vercel Cron job for the daily player sync

## Setup

Requirements: Node 20.9+ (developed on Node 24) and Python 3.11+ (developed on 3.14).

```bash
npm install                          # also runs `prisma generate`
cp .env.example .env                 # then set DATABASE_URL if not using the local DB
npm run db:start                     # free local Postgres on port 5433 (stop with npm run db:stop)
npx prisma migrate deploy            # create tables

# Python stats pipeline (one time)
cd pipeline
py -m venv .venv                     # macOS/Linux: python3 -m venv .venv
.venv/Scripts/pip install -r requirements.txt   # macOS/Linux: .venv/bin/pip
cd ..

npm run league:import -- <leagueId>  # optional: import a league from the command line
npm run daily                        # pull NBA stats + compute values (about 1 min first time)
npm run dev                          # http://localhost:3000
```

### Database options

- **Local (default in `.env.example`):** `npm run db:start` runs real PostgreSQL from the
  `embedded-postgres` npm package. It's free, needs no install, and keeps its data in `./.pgdata`.
  On Windows it runs in its own hidden window, so stopping other terminal programs doesn't shut it down.
- **Hosted (Supabase or any Postgres):** set `DATABASE_URL` to the connection string and run
  `npx prisma migrate deploy`.

### Environment variables

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string |
| `PG_POOL_MAX` | Connection pool size (1 for the local dev server) |
| `CRON_SECRET` | Bearer token required by `/api/cron/*` (Vercel Cron sends it automatically) |

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js |
| `npm test` | Vitest unit tests |
| `npm run typecheck` | Generate route types and run `tsc` |
| `npm run verify:sleeper -- <leagueId> [username]` | Checks every Sleeper endpoint we use against a real league |
| `npm run db:start` / `db:stop` | Start or stop the local Postgres |
| `npm run db:migrate` | Create or apply Prisma migrations |
| `npm run daily` | Python stats pipeline, then the value model (writes today's snapshot) |
| `npm run model:run -- --top 50` | Recompute values only and print the top N |
| `npm run league:import -- <id>` | Import or refresh a league from the CLI |
| `npm run players:sync` | Force-refresh the Sleeper player cache |
| `npm run model:backfill -- [from] [to]` | Reconstruct missing daily value snapshots from box scores |

## How data flows

- **The site reads only from our database.** Sleeper is called live only on league import or refresh
  (`POST /api/league/import`) and on username lookup (`GET /api/sleeper/user-leagues`).
- **The Sleeper player list** (`/players/nba`, about 2.5 MB) is cached in the `Player` table and refreshed
  at most once per 24h (`SyncLog` table). The refresh runs from the daily cron (`/api/cron/sync-players`,
  see `vercel.json`) or automatically before an import if the cache is stale.
- **Rate limiting:** the Sleeper client caps itself at 600 calls/min (Sleeper's limit is 1000) and
  retries on 429/5xx.

## League import

- **Input:** paste a league ID, or enter a username to list that user's NBA leagues for the current season.
- **What's stored:** league settings, scoring, roster slots, users (team names), rosters, drafts and a full pick grid.
- **Roster slots:** `roster_positions` gives the starters (PG/SG/SF/PF/C/G/F/UTIL) and bench (BN).
  IR comes from `settings.reserve_slots` and taxi from `settings.taxi_slots`.
- **Scoring type:** detected from `settings` and `scoring_settings` (points vs H2H categories vs roto).
- **Picks:** every team gets its own pick in each round of the next 3 drafts, then `traded_picks`
  (`roster_id` = original owner, `owner_id` = current owner) reassigns ownership. If this season's
  rookie draft is complete, the window starts next season.
- **Refresh:** re-running the import replaces the league's child rows in one transaction.

## Sleeper NBA API notes (verified 2026-11-19)

All endpoints we use work for NBA: `/state/nba`, `/league/{id}` and its `/rosters`, `/users`,
`/traded_picks` and `/drafts`, plus `/draft/{id}/picks`, `/user/{name}`,
`/user/{id}/leagues/nba/{season}` and `/players/nba`.

Sleeper does **not** provide the following, so they come from elsewhere:

- **NBA person IDs:** mapped in Phase 2 by name + team + birthdate. Fix mismatches in `PlayerIdOverride`.
- **NBA draft year and pick:** from `nba_api`.
- **Contracts:** no free source. `Player.contractThrough` is optional and filled in by hand.

**Category leagues:** detection is implemented but hasn't been checked against a real Sleeper
category league yet.

## Data pipeline (`pipeline/`)

`nba_pipeline.run_daily` writes everything to Postgres. Each source is fetched once and then skipped
unless noted.

- **nba_api, all-time player index:** height, weight, draft year/round/pick, roster status. Refreshed every run.
- **nba_api, season totals + advanced stats:** every season since 2000-01 (about 13k player-seasons).
  This is the history behind the comparable-player engine. The current season is refreshed every run.
- **nba_api, regular-season box scores:** the last 3 seasons + current. Fantasy points are computed
  exactly from these, including bonuses and double/triple-doubles.
- **nba_api, games started:** current + last season, to show how teams are using players now.
  Refreshed every run.
- **nba_api, draft combine:** wingspan, standing reach, vertical, lane agility, sprint, back to 2000.
- **ESPN primary positions:** the first position ESPN lists (Sengun = C). Matched to Sleeper by
  name + birthdate. Refreshed every run.
- **Sleeper:** depth charts (position + order), injury status, body part and notes, height and weight.
  Synced daily from the cached `/players/nba`.

**ID mapping** (NBA to Sleeper):
1. `PlayerIdOverride` rows (manual fixes).
2. Normalized full name, disambiguated by team, then age.
3. Last name + first initial + team.

Mapping is limited to players active in recent seasons, so a retired namesake can't take a current
player's ID.

## Player model (`src/lib/model/`, every weight in `src/config/model.ts`)

Production is split into **rate x role**: fantasy points per 36 minutes ("talent") times minutes per
game ("how the team uses him").

1. **Talent rate (FP/36):** last two seasons weighted **65/35**. Early in a season it blends from the
   two completed seasons toward (current, last) until 25 games. Small samples are shrunk toward a prior
   using 400 pseudo-minutes. The prior is replacement level for veterans and the rookie-comp rate for
   rookies.
2. **Current role (Y1 minutes):** this season's minutes per game, phased in over 12 games. Rookies and
   players who haven't played yet use their Sleeper depth-chart slot (30 / 22 / 15 / 10 / 7 / 5 minutes).
3. **Comparable players** (similarity scores, the same idea as PECOTA / CARMELO):
   - For each player, find the 30 nearest historical player-seasons at the same age (+/-1) on per-36
     production, usage, efficiency, minutes, height, weight, wingspan minus height, and draft slot.
   - Players with fewer than 250 NBA minutes are matched against past **rookies** on draft slot, age,
     height, weight and wingspan instead.
   - From what those players actually did over the next 4 seasons, the engine gets: per-36 growth
     (age-gap corrected, measured from a blended base to avoid regression bias), minutes change,
     minutes level, and the share still in the league.
4. **Projection Y2-Y5:**
   - Rate = 60% comps' growth + 40% age curve. The age curve is +6%/yr at 21, flat at 27-29, -1.5% at
     30, -4% at 32, -10% at 35+.
   - Minutes converge from the current role toward the minutes comparable players earned
     (35% to 85% by Y5), so talented-but-buried players climb as opportunity opens.
   - **Positional logjam:** each young, established, better teammate at the same primary position on
     the same NBA team slows minutes growth.
5. **Availability:**
   - Share of team games played in recent rotation seasons. Benched DNPs don't count as injuries.
   - Drops 1.5%/yr past 30.
   - Current Sleeper injury status scales this season's games: day-to-day 0.97, out 0.8, surgery
     0.6, season-ending 0.1.
   - Achilles/ACL injuries also dent next season's rate.
6. **Year value** = value over replacement (softplus around the 150th-best projected FP/G) x
   (0.5 + 0.5 x availability).
7. **Upside (ceiling):** each player's floor and ceiling come from the 20th / 80th-percentile outcomes
   of his comps. In Years 2-5, dynasty value credits 30% of the gap between expected and ceiling. Young
   players with real upside gain; journeymen whose comps are bunched together don't.
8. **Longevity:** prime years left after the 5-year window (up to 3, until age 30, decaying 0.7/yr)
   add value at the Y5 weight. Anyone 30+ by Year 5 gets none.
9. **Dynasty value** = Y1x1.00 + Y2x0.85 + Y3x0.70 + Y4x0.55 + Y5x0.45 + longevity, scaled to 0-10,000.
   **Redraft value** = Y1 only (a 1-year window, no upside), scaled separately.
10. **Ranks:** overall, plus positional ranks at each player's **primary position only** (ESPN first,
   Sleeper fallback). Tiers come from Jenks natural breaks on sqrt(value). Dynasty and Redraft each get
   their own ranks and tiers. Every modeled player gets a daily `ValueSnapshot`; the rankings pages show
   the top 450.
11. **Scouting adjustments:** `scoutingAdjustments` in the config multiplies a player's talent rate.
   Use it for things box scores can't see yet, like a rookie's college tape.

## Draft picks

- **Curve:** the expected value of each overall rookie-draft pick comes from the **real values of the
  current rookie class**. Pick k lands the j-th best rookie with a normal probability around j = k,
  because drafters miss. So the 1.01 is worth slightly less than the best rookie, and value slides pick
  by pick.
- **Future drafts:** the curve x **class strength** x a **years-out discount**.
  - Class strength (relative to 2026, the anchor class): 2027 0.75 (weak on paper per the nbadraftroom.com
    mock as of 11/18/26: no consensus franchise-level prospect), 2028 0.92 (revisit next year), 2029 0.95.
  - Years-out discount: 0.88 / 0.78 / 0.70 for drafts 1, 2 or 3 years away.
  - So a 2027 1.01 is worth about two-thirds of what the 2026 1.01 turned into, and less than a 2028 1.01.
  - Edit both in the config as prospect information develops.
- **Slot:**
  - **Next year's** picks use the original owner's **current standings** ("if the season ended today";
    worst record = 1.01). Slot uncertainty shrinks as the season is played.
  - **Later** picks use the original owner's projected future team strength, with wider uncertainty.

## Power rankings (`src/lib/league/outlook.ts`)

Per team:

- **Overall:** star-weighted dynasty value of players + picks. Assets are sorted and weighted
  0.9^(i-1), so depth counts less than stars.
- **Current:** best Year-1 starting lineup for the league's slots.
- **Future:** star-weighted value of Years 2-5 + picks.
- **PG/SG/SF/PF/C:** top 2 players at each primary position.
- **Picks:** total pick value.
- **Label:** Contender / Fringe / Rebuilder from the Current rank (top, middle, bottom third).

These are shown as a green-to-red heatmap. The team page adds the best lineup, an age-profile chart and
valued picks.

## Trade calculator (`/trade`, `src/lib/trade/evaluate.ts`)

- **Modes:**
  - **Dynasty:** 5-year value.
  - **Redraft:** this season only; picks are worth 0.
  - **Contender:** year weights 1/.7/.4/.2/.1; picks x0.7.
  - **Rebuilding:** year weights .4/.7/.9/.9/.8; picks x1.25.
- **Stud adjustment:** each asset counts v x (1 + 0.6 x (v/10,000)^1.8), so two mid players never equal
  one star. Each extra piece received costs a roster spot (250).
- **Verdict:** fair under a 5% gap, slight win under 15%, big win above that. Comes with a value bar and
  "to even it up, add..." suggestions.
- **With a league:** trade from real rosters and picks (optionally three teams) and see every involved
  team's power-ranking ranks before and after.

## Tools

### Schedule Advantage Finder (`/schedule`, `src/lib/schedule/`)

- **Schedule:** the NBA regular-season schedule comes from nba_api `ScheduleLeagueV2` → `NbaGame`, refreshed by the
  daily pipeline.
- **Fantasy weeks:** Monday-Sunday, with week 1 = the week of opening night (matches Sleeper). Extended weeks
  around the All-Star break are not modeled.
- **Usable starts:** a daily lineup optimizer (max-cardinality bipartite matching, best players first)
  fills the league's starter slots from players with a game that day. IR and taxi are excluded.
  Wasted = games with no open slot.
- **Projected points:** Y1 projected FP/G × availability for each start. Category leagues show
  default-points FP.
- **Matchup:** your team vs this week's opponent, from Sleeper `/matchups/{week}` (stored at import).
- **Streamers:** unrostered players ranked by the projected points they add on days you have an open
  slot, over the rest of the week.
- **Playoff weeks:** `playoff_week_start` + one week per round (ceil(log2(playoff_teams))). Shows your
  players' games and usable starts in each playoff week.
- **Calendar and heatmap:** games per team per day and per week. Back-to-backs are marked.
  Off-nights = days with ≤ 7 NBA games.

### Injury Impact Tracker (`/injuries`, `src/lib/injuries/`)

- **Reported:** status, body part and notes from Sleeper's NBA player feed, with Sleeper's
  `news_updated` timestamp. Every status change we observe during a sync is stored in `InjuryEvent`
  (history starts at our first sync). There's no free structured feed for the official NBA injury
  report, so we don't claim it as a source.
- **Projected fantasy effect** (clearly labeled as a model estimate):
  - Observed this season: teammates' minutes and FP/G in games without the injured player vs games
    with him (needs ≥ 2 games without; sample sizes shown).
  - Depth chart: the next players at his Sleeper depth-chart position, with 60/25/15% of his minutes.
- **Waiver availability:** with a league selected, shows who's rostered and who's on waivers.

### Breakout Player Detector (`/breakouts`, `src/lib/breakouts/`)

- **Windows:** the last 7 / 14 / 30 days (ending at the latest game in the database).
- **Baseline:** last season (each game at half weight) plus this season before the window. Needs
  ≥ 3 baseline games and ≥ 10 min/game in the window.
- **Score (0-100), every component shown:**
  - minutes Δ: 35 points (full at +8 min)
  - FP/G Δ: 30 points (full at +8)
  - usage proxy Δ: 15 points ((FGA + 0.44·FTA + TOV)/36, full at +4)
  - FP/36 Δ: 10 points (full at +6)
  - opportunity: 10 points (minutes/game of Out/IR teammates at his primary position, full at 30)
  - Windows with fewer than 3 games are scaled down.
- **Dynasty mode** multiplies by an age factor (≤ 23: 1.0, 24-26: 0.9, 27-29: 0.75, 30+: 0.6).
  Redraft mode doesn't.
- **Reasons** are generated from the same numbers. With a league selected, there's a "waiver-available
  only" filter.

### Dynasty Stock Market (`/market`, `src/lib/market/`)

- **Price** = dynasty value / 100 (0-100; the best player = 100), tracked daily. Every price is a
  **model estimate**.
- **History before daily snapshots began** is reconstructed (`npm run model:backfill`): the model
  re-runs as of each past date using only box scores up to that date. These snapshots are flagged
  `reconstructed` because they don't know past injuries or depth charts.
- **Risers and fallers** over 7 / 30 days, with sparklines. Each move is explained by its biggest
  driver: per-minute production, minutes (opportunity), expected games (injury) or the Year 3-5
  outlook.
- **Buy low / sell high** (labeled as model signals; only for players already worth ≥ 10 at the start
  of the window):
  - Buy low: down ≥ 10% while per-minute production held up.
  - Sell high: up ≥ 15% at age 29+, on a minutes spike without better play, or on a per-minute
    production spike of +20% or more.
- **Watchlist:** saved in the browser (localStorage). No account needed.
- **Team portfolios:** players + picks, 7/30-day change, and allocation by age group and picks.
- **Observed trades:** completed trades from Sleeper's transaction log (`LeagueTransaction`), shown
  with our estimates on the trade date and today.

### Season simulator (`src/lib/sim/`)

- **How it works:** 10,000 Monte Carlo runs of the rest of the regular season and playoffs, seeded
  and reproducible.
  - Weekly team points ~ Normal(projected, cv × projected).
  - Projected points come from the daily lineup optimizer for each remaining week.
  - The current week = points already scored + a projection of the remaining days.
  - The cv is measured from the league's completed weeks, shrunk toward 12% early on.
  - Standings tiebreak: points for. Playoffs: top N with byes, one week per round.
- **Cache:** results are cached for 10 minutes per league.
- **Used by:** the pick predictor and power rankings (next draft's slot), and the Championship
  Simulator next.

### Draft Pick Value Predictor (`/picks`, `src/lib/picks/`)

- **Slot distribution:**
  - Next draft: the simulation's final standings, assuming reverse regular-season standings.
  - Later drafts: projected team strength with a wide spread.
- **Value:** expected value over the slot distribution on the pick-value curve. Also reports upside
  (20th-percentile slot), downside (80th), ± spread, the likely slot range (10th-90th) and top-3 odds.
- **Comparisons:** each pick is matched to the 3 players with the closest dynasty value.
- **Also on the page:** the projected draft-order matrix, team pick portfolios, and the value-by-slot
  table for each draft.

### Championship Probability Simulator (`/simulator`, `src/lib/sim/`)

- Runs the season simulator (above) 10,000 times. Shows each team's playoff, bye, finals and title
  odds, projected wins and expected finish.
  - The ± on title odds is the Monte Carlo error, sqrt(p(1-p)/runs).
  - Model error (wrong projections) is larger and is called out separately.
- **Charts:** title-odds bar chart and a finish-distribution grid (team × final place). Playoff spots
  are highlighted.
- **This week's matchups:** closed-form win probability. Each side's final score is points already
  banked plus Normal(rest-of-week projection, cv × projection). The cv is scaled up when only a few
  days are left, because a smaller remaining slate is relatively noisier.
- **What-if trades** (`POST /api/simulator/whatif`): move players between rosters and re-run.
  - Before and after use the same random seed, so differences come from the trade, not noise.
  - Nothing is sent to Sleeper.
- **Assumptions** are listed on the page: the projection source, the measured cv, tiebreaks, the
  playoff format, weeks with unscheduled games, and that future transactions and injuries aren't
  simulated.

### League history (`src/lib/league/history.ts`, `src/lib/history/`)

- **Import:** on import or refresh, the current season and every previous season Sleeper links to
  (`previous_league_id`, up to 10) are stored in `LeagueSeason`, `SeasonRoster`, `SeasonMatchup` and
  `SeasonBracket`. Completed past seasons are fetched once.
- **Games:** matchups are paired by `matchup_id`.
  - Only scored weeks count.
  - Playoff-week games count only if they're in a bracket: the winners bracket is "playoff", the
    losers bracket is "consolation".
  - Bracket place 1 = the title game.
- **Identity:** managers are Sleeper user IDs (owners); franchises are roster IDs.

### Rivalry Tracker (`/rivalries`)

- **Imported records only.**
- **For each pair of managers:** series record, points, average margin, closest game and biggest
  blowout, current streak, playoff meetings, upsets, and a matchup timeline.
- **Upset:** the winner's season win% entering that week was at least .250 below the loser's.
- **Rivalry score (0-100):** volume 35 (full at 8 meetings) + closeness 30 + balance 20 + playoff
  meetings 15. The parts are shown.
- **Shareable card:** `GET /api/rivalry-card?league=&a=&b=` returns a 1200×630 PNG via `next/og`,
  with download and copy-link buttons.

### Fantasy Hall of Fame (`/halloffame`)

- **Rankings:** managers or franchises, with seasons, titles, finals, playoff trips, playoff W-L,
  regular-season record, win% and points.
- **Customizable HoF score:** titles × 30 + finals × 12 + playoff trips × 5 + win% × 40, inducted at
  ≥ 60 with ≥ 3 completed seasons. Every weight is editable on the page and kept in the URL, so you can
  share it.
- **Other sections:** championship banners, manager profiles (season by season: record, seed, points,
  finish, awards) and a league record book.
- **Awards per completed season:** Champion, Runner-up, Regular-season #1 seed, Points leader,
  Season-high week.
- **Titles and inductions only count completed seasons.**
- **Demo mode (`?demo=1`):** a deterministic, clearly labeled fake 8-team league ("Demo Manager 1-8")
  with 3 completed seasons, to preview multi-season views. It is never mixed with real data.

## Sleeper Lock-In format (`src/lib/model/lockin.ts`)

- **The rule** (Sleeper's default for new basketball leagues): only **one game per player per week**
  counts.
  - After each game the manager can lock it in before the player's next game. Otherwise the last game
    of the week counts (zero if he doesn't play).
  - Locks are final, and only starters can be locked.
- **Detection:** Sleeper's league `settings.game_mode = 1`. This is inferred: Lock-In weekly totals
  are about 9 starters × one game (~200), versus ~600 when every game counts. Absent or 0 means
  standard.
- **Value:** playing Lock-In optimally is an optimal-stopping problem.
  - V(1) = E[X] and V(k) = E[max(X, V(k−1))], computed on each player's own game scores relative to
    his average (current + last season).
  - With ~3.4 games a week the typical boost is about 1.27× an average game. Boom-or-bust scorers get
    more (up to ~1.6×), steady scorers less (~1.2×).
  - Small samples are shrunk toward the league-typical boost (20 pseudo-games).
- **Availability** becomes the chance of playing at least one game in a week: 1 − (1 − p)^k. k is
  calibrated from last season's real weeks, because injuries are correlated within a week.
- **Profiles:** each league is valued in its own format, and `default-lockin` gives default scoring
  in Lock-In. The rankings page has Standard / Lock-In switches.
- **Simulator and schedule in Lock-In leagues:**
  - A team's week = its best lineup of players' Lock-In values. Each player's value is his average
    game × the boost for his number of games that week × the chance he plays.
  - Extra games are chances, not points.
  - In the current week, the remaining upside is the gap between the full-week projection and the
    points already on the board, scaled by the days left.
  - Waiver suggestions only list players who'd beat a current starter.

## ESPN, Yahoo and Fantrax leagues

The home page import form has Sleeper / ESPN / Yahoo / Fantrax tabs. You can paste either a league ID or the league's web address.

- **ESPN** (`src/lib/espn/league.ts`):
  - Imported as a **redraft** league, so Rankings open in Redraft and Picks shows no future picks.
  - Reads ESPN's unofficial league feed. The league must be **viewable to the public** (an ESPN league setting).
  - For a private league, you can set `ESPN_S2` and `ESPN_SWID` in `.env` (cookies from your own ESPN login). They are only ever read on the server.
  - Scoring, lineup slots, records and the weekly schedule all come across, so the simulator works.
  - Category leagues use default points values.
- **Yahoo** (`src/lib/yahoo/league.ts`, `src/lib/yahoo/oauth.ts`):
  - Imported as a **redraft** league. Brings over scoring, lineup slots, records, team logos, rosters and the weekly schedule.
  - Yahoo only shares leagues with a signed-in user, so setup takes one time:
    1. Create a free app at https://developer.yahoo.com/apps/create: Installed Application, redirect URI `oob`, permission Fantasy Sports → Read.
    2. Put its keys in `.env` as `YAHOO_CLIENT_ID` and `YAHOO_CLIENT_SECRET`, then restart the site.
    3. On the Yahoo tab, click "Sign in with Yahoo", click Allow, and paste back the code Yahoo shows. Your NBA leagues are then listed to import.
  - The login token is saved only in `.data/yahoo-token.json` (git-ignored), is refreshed automatically, and never reaches the browser.
- **Fantrax** (`src/lib/fantrax/league.ts`):
  - Reads Fantrax's public feed: rosters, standings and traded future picks. A league with future picks is treated as dynasty.
  - The feed has **no scoring settings and no schedule**. Values therefore use default points scoring (the league page says so), and the simulator explains why it has no odds.
- **Shared** (`src/lib/league/save-external.ts`, `player-match.ts`, `ids.ts`):
  - Our IDs are `espn-<id>` / `fantrax-<id>`, so they never collide with Sleeper IDs.
  - Players are matched by ESPN ID, then by name and team. Ambiguous names are left out and listed on the league page, never guessed.
  - Rivalries, Hall of Fame and observed trades are Sleeper-only for now.

## Design

- The home page and every tool page (except Rankings) use `PageHero`: Anton display type with an
  animated orange accent, drifting glow, grid texture and a large faint glyph.
- The styles live in `src/app/globals.css` (`fcf-*` classes) and respect `prefers-reduced-motion`.

## Project layout

```
prisma/                 schema + migrations
src/app/                pages and API route handlers
src/config/model.ts     every model weight/constant
src/lib/sleeper/        typed Sleeper client, rate limiter, players cache
src/lib/league/         import, scoring detection, roster slots, pick grid, page queries
src/lib/model/          projection, value, rankings, tiers, insights, scoring → SQL, model runner
src/lib/values/         read queries for rankings / player / league pages
src/lib/trade/          trade evaluation (modes, stud adjustment, even-it-up)
src/lib/schedule/       fantasy weeks, daily lineup optimizer, streamers
src/lib/injuries/       with/without splits, depth-chart beneficiaries
src/lib/breakouts/      breakout score
src/lib/market/         stock prices, move drivers, buy/sell signals, portfolios, observed trades
src/lib/sim/            Monte Carlo season + playoff simulator
src/lib/picks/          pick slot distributions and value predictions
src/lib/history/        head-to-head games, rivalries, Hall of Fame, record book, demo league
src/components/         UI components
scripts/                one-off tools (endpoint verification)
tests/                  Vitest unit tests
pipeline/               Python nba_api pipeline
```
