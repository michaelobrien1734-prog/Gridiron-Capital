/** Dynasty Stock Market data (reads our DB only). */
import { prisma } from "@/lib/db";
import { ageFrom } from "@/lib/format";
import { getLeagueView } from "@/lib/league/queries";
import { explainChange, pointAtOrBefore, price, signal, type SnapPoint } from "./signals";

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Value history (last `days`) for every player in a profile, plus current info. */
export async function marketBoard(profile: string, days = 31) {
  const latest = await prisma.valueSnapshot.findFirst({ where: { profile }, orderBy: { date: "desc" }, select: { date: true } });
  if (!latest) return null;
  const since = new Date(latest.date.getTime() - days * DAY);
  const rows = await prisma.$queryRawUnsafe<
    { sleeperId: string; date: Date; value: number; rank: number; rate36: number; mpg: number; avail: number; lt: number; reconstructed: boolean }[]
  >(
    `SELECT "sleeperId", date, "dynastyValue" AS value, "overallRank" AS rank,
            (projection->'rate36'->>0)::float8 AS rate36, (projection->'mpg'->>0)::float8 AS mpg,
            (projection->'availability'->>0)::float8 AS avail,
            ((projection->'mid'->>2)::float8 + (projection->'mid'->>3)::float8 + (projection->'mid'->>4)::float8) / 3 AS lt,
            reconstructed
     FROM "ValueSnapshot" WHERE profile = $1 AND date >= $2 ORDER BY date ASC`,
    profile,
    since,
  );
  const series = new Map<string, SnapPoint[]>();
  const rankNow = new Map<string, number>();
  for (const r of rows) {
    if (!series.has(r.sleeperId)) series.set(r.sleeperId, []);
    series.get(r.sleeperId)!.push({
      date: iso(r.date), value: r.value, rate36: r.rate36 ?? 0, mpg: r.mpg ?? 0, availability: r.avail ?? 1,
      longTerm: r.lt ?? 0, reconstructed: r.reconstructed,
    });
    if (r.date.getTime() === latest.date.getTime()) rankNow.set(r.sleeperId, r.rank);
  }
  const players = await prisma.player.findMany({
    where: { sleeperId: { in: [...rankNow.keys()] } },
    select: { sleeperId: true, nbaId: true, fullName: true, team: true, primaryPosition: true, position: true, birthDate: true, injuryStatus: true },
  });
  const latestIso = iso(latest.date);
  const d7 = iso(new Date(latest.date.getTime() - 7 * DAY));
  const d30 = iso(new Date(latest.date.getTime() - 30 * DAY));
  const firstDate = rows.length ? iso(rows[0].date) : latestIso;

  const stocks = players.map((p) => {
    const s = series.get(p.sleeperId) ?? [];
    const cur = s[s.length - 1];
    const w = pointAtOrBefore(s, d7) ?? (s[0]?.date <= d7 ? s[0] : undefined);
    const m = pointAtOrBefore(s, d30) ?? s[0];
    const age = ageFrom(p.birthDate);
    const vs = (prev?: SnapPoint) => (prev && cur ? { abs: price(cur.value) - price(prev.value), pct: prev.value > 0 ? (cur.value - prev.value) / prev.value : null, from: prev.date } : null);
    return {
      sleeperId: p.sleeperId,
      nbaId: p.nbaId,
      name: p.fullName,
      team: p.team,
      position: p.primaryPosition ?? p.position,
      age,
      injuryStatus: p.injuryStatus,
      rank: rankNow.get(p.sleeperId)!,
      price: cur ? price(cur.value) : 0,
      change7: vs(w),
      change30: vs(m),
      spark: s.map((x) => price(x.value)),
      drivers: m && cur ? explainChange(m, cur) : [],
      signal: m && cur ? signal(m, cur, age) : null,
    };
  });
  stocks.sort((a, b) => a.rank - b.rank);
  return { latest: latestIso, firstDate, stocks, reconstructedThrough: lastReconstructed(rows) };
}

function lastReconstructed(rows: { date: Date; reconstructed: boolean }[]) {
  const r = rows.filter((x) => x.reconstructed);
  return r.length ? iso(r[r.length - 1].date) : null;
}

/** League teams as asset portfolios: holdings, value change, allocation. */
export async function portfolios(leagueId: string, board: NonNullable<Awaited<ReturnType<typeof marketBoard>>>) {
  const league = await getLeagueView(leagueId);
  if (!league) return null;
  const byId = new Map(board.stocks.map((s) => [s.sleeperId, s]));
  return league.teams.map((t) => {
    const holdings = t.players.map((p) => ({ ...p, stock: byId.get(p.sleeperId) ?? null }));
    const now = holdings.reduce((s, h) => s + (h.stock?.price ?? 0), 0);
    const ago = (k: "change7" | "change30") => holdings.reduce((s, h) => s + (h.stock ? h.stock.price - (h.stock[k]?.abs ?? 0) : 0), 0);
    const picks = t.picks.reduce((s, p) => s + p.value / 100, 0);
    const bucket = (lo: number, hi: number) => holdings.filter((h) => h.age != null && h.age >= lo && h.age <= hi).reduce((s, h) => s + (h.stock?.price ?? 0), 0);
    const movers = holdings.filter((h) => h.stock?.change30).sort((a, b) => (b.stock!.change30!.abs) - (a.stock!.change30!.abs));
    return {
      rosterId: t.rosterId,
      name: t.teamName,
      label: t.outlook.label,
      playersNow: now,
      picks,
      total: now + picks,
      change7: now - ago("change7"),
      change30: now - ago("change30"),
      allocation: { young: bucket(0, 24), prime: bucket(25, 28), vet: bucket(29, 99), picks },
      topGainer: movers[0] ?? null,
      topLoser: movers[movers.length - 1] ?? null,
    };
  }).sort((a, b) => b.total - a.total);
}

/** Observed trades in a league (Sleeper transactions) with our value estimates then and now. */
export async function observedTrades(leagueId: string, profile: string) {
  const trades = await prisma.leagueTransaction.findMany({
    where: { leagueId, type: "trade", status: "complete" },
    orderBy: { createdAt: "desc" },
  });
  if (!trades.length) return [];
  const league = await getLeagueView(leagueId);
  const ids = [...new Set(trades.flatMap((t) => Object.keys(t.adds as Record<string, number>)))];
  const [players, snaps] = await Promise.all([
    prisma.player.findMany({ where: { sleeperId: { in: ids } }, select: { sleeperId: true, nbaId: true, fullName: true, team: true } }),
    prisma.valueSnapshot.findMany({ where: { profile, sleeperId: { in: ids } }, select: { sleeperId: true, date: true, dynastyValue: true }, orderBy: { date: "asc" } }),
  ]);
  const name = new Map(players.map((p) => [p.sleeperId, p]));
  const valueAt = (id: string, d: Date) => {
    const s = snaps.filter((x) => x.sleeperId === id && x.date <= d);
    return s.length ? s[s.length - 1].dynastyValue : null;
  };
  const valueNow = (id: string) => {
    const s = snaps.filter((x) => x.sleeperId === id);
    return s.length ? s[s.length - 1].dynastyValue : null;
  };
  return trades.map((t) => {
    const adds = t.adds as Record<string, number>;
    const picks = t.draftPicks as { season: string; round: number; roster_id: number; owner_id: number }[];
    return {
      id: t.id,
      date: iso(t.createdAt),
      sides: t.rosterIds.map((rid) => ({
        rosterId: rid,
        team: league?.nameByRoster[rid] ?? `Team ${rid}`,
        players: Object.entries(adds)
          .filter(([, to]) => to === rid)
          .map(([id]) => ({ sleeperId: id, nbaId: name.get(id)?.nbaId ?? null, team: name.get(id)?.team ?? null, name: name.get(id)?.fullName ?? id, valueThen: valueAt(id, t.createdAt), valueNow: valueNow(id) })),
        picks: picks
          .filter((p) => p.owner_id === rid)
          .map((p) => ({ label: `${p.season} round ${p.round}`, from: league?.nameByRoster[p.roster_id] ?? `Team ${p.roster_id}` })),
      })),
    };
  });
}
