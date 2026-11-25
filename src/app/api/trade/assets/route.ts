import { prisma } from "@/lib/db";
import { ageFrom } from "@/lib/format";
import { getLeagueView } from "@/lib/league/queries";
import { pickLabel, pickValue, slotDistribution } from "@/lib/model/picks";
import { currentNbaSeason, seasonStartYear } from "@/lib/model/season";
import type { TradeAsset } from "@/lib/trade/evaluate";
import { latestSnapshotDate, pickCurves, resolveProfile } from "@/lib/values/queries";

/** Everything the trade calculator can trade: players (+ league picks, or generic picks without a league). */
export async function GET(request: Request) {
  const leagueId = new URL(request.url).searchParams.get("league");
  const profile = await resolveProfile(leagueId);
  const date = await latestSnapshotDate(profile);
  if (!date) return Response.json({ error: "No values yet. Run the daily job." }, { status: 503 });

  const snaps = await prisma.valueSnapshot.findMany({ where: { profile, date } });
  const league = leagueId ? await getLeagueView(leagueId) : null;
  const ownerOf = new Map<string, number>();
  for (const t of league?.teams ?? []) for (const p of t.players) ownerOf.set(p.sleeperId, t.rosterId);

  const ids = [...new Set([...snaps.map((s) => s.sleeperId), ...ownerOf.keys()])];
  const players = await prisma.player.findMany({ where: { sleeperId: { in: ids } } });
  const snapBy = new Map(snaps.map((s) => [s.sleeperId, s]));
  const assets: TradeAsset[] = players.map((p) => {
    const s = snapBy.get(p.sleeperId);
    const proj = s?.projection as { yearValues?: number[] } | undefined;
    return {
      id: `p:${p.sleeperId}`,
      kind: "player",
      name: p.fullName,
      nbaId: p.nbaId,
      team: p.team,
      sub: `${s?.position ?? p.primaryPosition ?? p.position ?? ""} · ${p.team ?? "FA"} · ${ageFrom(p.birthDate) ?? "?"}`,
      ownerRosterId: ownerOf.get(p.sleeperId) ?? null,
      dynastyValue: s?.dynastyValue ?? 0,
      redraftValue: s?.redraftValue ?? 0,
      yearValues: proj?.yearValues ?? null,
    };
  });

  if (league) {
    for (const t of league.teams) {
      for (const pk of t.picks) {
        assets.push({
          id: `k:${pk.season}:${pk.round}:${pk.originalRosterId}`,
          kind: "pick",
          name: pk.label,
          sub: pk.originalRosterId === t.rosterId ? "own pick" : `via ${league.nameByRoster[pk.originalRosterId]}`,
          ownerRosterId: t.rosterId,
          dynastyValue: pk.value,
          redraftValue: 0,
          yearValues: null,
        });
      }
    }
  } else {
    // Generic picks for a 12-team league: early / mid / late in each of the next drafts.
    const curves = await pickCurves(profile);
    const teams = 12;
    for (const season of Object.keys(curves).sort()) {
      for (const round of [1, 2]) {
        for (const [tag, slot] of [["early", 2], ["mid", 6.5], ["late", 11]] as const) {
          const offset = Number(season) - seasonStartYear(currentNbaSeason());
          const v = pickValue(curves[season], round, slotDistribution(slot, offset === 1 ? 1 : 2, teams));
          assets.push({
            id: `k:${season}:${round}:${tag}`,
            kind: "pick",
            name: `${season} ${round === 1 ? "1st" : "2nd"} (${tag})`,
            sub: `~${pickLabel(round, slot)} in a 12-team league`,
            ownerRosterId: null,
            dynastyValue: v,
            redraftValue: 0,
            yearValues: null,
          });
        }
      }
    }
  }

  assets.sort((a, b) => b.dynastyValue - a.dynastyValue);
  return Response.json({
    profile,
    league: league ? { id: league.id, name: league.name, teams: league.teams.map((t) => ({ rosterId: t.rosterId, name: t.teamName })) } : null,
    assets,
  });
}
