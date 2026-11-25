/**
 * Verify every Sleeper NBA endpoint we depend on against a real league.
 * Usage: npm run verify:sleeper -- <leagueId> [username]
 */
import { sleeper } from "../src/lib/sleeper/client";

async function check(name: string, fn: () => Promise<unknown>, describe: (v: never) => string) {
  try {
    const v = await fn();
    console.log(`  OK    ${name.padEnd(28)} ${describe(v as never)}`);
    return v;
  } catch (e) {
    console.log(`  FAIL  ${name.padEnd(28)} ${(e as Error).message}`);
    return null;
  }
}

async function main() {
  const leagueId = process.argv[2];
  if (!leagueId) throw new Error("Pass a league ID");
  console.log(`Verifying Sleeper NBA endpoints with league ${leagueId}\n`);

  const state = (await check("/state/nba", sleeper.nbaState, (s: { season: string }) => `season ${s.season}`)) as
    | { season: string }
    | null;
  const league = (await check("/league/{id}", () => sleeper.league(leagueId), (l: { name: string; sport: string }) =>
    `${l.name} (${l.sport})`)) as { draft_id: string | null; settings: Record<string, unknown> } | null;
  await check("/league/{id}/rosters", () => sleeper.rosters(leagueId), (r: unknown[]) => `${r.length} rosters`);
  const users = (await check("/league/{id}/users", () => sleeper.users(leagueId), (u: unknown[]) =>
    `${u.length} users`)) as { user_id: string; display_name: string }[] | null;
  await check("/league/{id}/traded_picks", () => sleeper.tradedPicks(leagueId), (t: unknown[]) => `${t.length} traded`);
  const drafts = (await check("/league/{id}/drafts", () => sleeper.drafts(leagueId), (d: unknown[]) =>
    `${d.length} drafts`)) as { draft_id: string }[] | null;
  if (drafts?.[0]) {
    await check("/draft/{id}/picks", () => sleeper.draftPicks(drafts[0].draft_id), (p: unknown[]) => `${p.length} picks`);
  }
  const username = process.argv[3] ?? users?.[0]?.display_name;
  if (username && state) {
    const user = (await check("/user/{username}", () => sleeper.user(username), (u: { user_id: string }) =>
      `user_id ${u.user_id}`)) as { user_id: string } | null;
    if (user) {
      await check("/user/{id}/leagues/nba/{season}", () => sleeper.userLeagues(user.user_id, state.season),
        (l: unknown[]) => `${l.length} leagues`);
    }
  }
  await check("/players/nba", sleeper.allPlayers, (p: Record<string, unknown>) => `${Object.keys(p).length} players`);

  if (league) {
    const s = league.settings;
    console.log(`\nLeague settings of note: type=${s.type} taxi_slots=${s.taxi_slots} reserve_slots=${s.reserve_slots} draft_rounds=${s.draft_rounds}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
