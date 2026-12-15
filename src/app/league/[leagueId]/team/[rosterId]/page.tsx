import Link from "next/link";
import { notFound } from "next/navigation";
import { BarChart } from "@/components/charts";
import { OutlookBadge } from "@/components/OutlookBadge";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PlayerRow } from "@/components/PlayerRow";
import { getLeagueView } from "@/lib/league/queries";

const AGE_BUCKETS = [
  { label: "≤22", max: 22 },
  { label: "23–25", max: 25 },
  { label: "26–28", max: 28 },
  { label: "29–31", max: 31 },
  { label: "32+", max: 99 },
];

export default async function TeamPage({ params }: PageProps<"/league/[leagueId]/team/[rosterId]">) {
  const { leagueId, rosterId } = await params;
  const league = await getLeagueView(leagueId);
  const team = league?.teams.find((t) => t.rosterId === Number(rosterId));
  if (!league || !team) notFound();
  const n = league.teams.length;
  const o = team.outlook;
  const byId = new Map(team.players.map((p) => [p.sleeperId, p]));
  const ageProfile = AGE_BUCKETS.map((b, i) => ({
    label: b.label,
    value: team.players
      .filter((p) => p.age != null && p.age <= b.max && (i === 0 || p.age > AGE_BUCKETS[i - 1].max))
      .reduce((s, p) => s + (p.value ?? 0), 0),
  }));

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/league/${league.id}`} className="text-sm text-zinc-400 hover:text-brand-400">← {league.name}</Link>
        <h1 className="mt-1 text-2xl font-bold leading-tight sm:text-3xl">{team.teamName}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-zinc-400">
          <span>@{team.ownerName}</span>
          <span className="font-mono text-zinc-200">{team.record}</span>
          <OutlookBadge label={o.label} />
          <span>avg age {o.avgAge ?? "—"}</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          ["Overall", `#${o.ranks.overall}`, o.overall.toLocaleString()],
          ["Current", `#${o.ranks.current}`, `${o.current.toFixed(1)} FP/G lineup`],
          ["Future", `#${o.ranks.future}`, o.future.toLocaleString()],
          ["Picks", `#${o.ranks.picks}`, o.picks.toLocaleString()],
          ["Total value", team.totalValue.toLocaleString(), `${team.playerValue.toLocaleString()} players + ${team.pickValue.toLocaleString()} picks`],
        ].map(([label, big, sub]) => (
          <div key={label} className={`fcf-card p-3 ${label === "Total value" ? "col-span-2 sm:col-span-1" : ""}`}>
            <div className="fcf-label">{label}</div>
            <div className="mt-1 text-xl font-bold tabular-nums">{big}</div>
            <div className="text-xs leading-snug text-zinc-500">{sub}{label !== "Total value" ? ` · of ${n}` : ""}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <section className="fcf-card p-4">
          <h2 className="fcf-h2 fcf-h2-sm">Roster (by dynasty value)</h2>
          <ul className="divide-y divide-white/5">
            {team.players.map((p) => (
              <PlayerRow key={p.sleeperId} p={p} leagueId={league.id} />
            ))}
          </ul>
        </section>
        <div className="space-y-6">
          <section className="fcf-card p-4">
            <h2 className="fcf-h2 fcf-h2-sm">Best Year-1 lineup</h2>
            <ul className="divide-y divide-white/5 text-sm">
              {o.lineup.map((l, i) => (
                <li key={i} className="flex items-center gap-3 py-2">
                  <span className="w-12 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">{l.slot === "SUPER_FLEX" ? "SFLEX" : l.slot}</span>
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    {l.sleeperId ? (
                      <>
                        <span className="shrink-0"><PlayerAvatar sleeperId={l.sleeperId} gsisId={byId.get(l.sleeperId)?.gsisId} name={byId.get(l.sleeperId)?.name ?? ""} team={byId.get(l.sleeperId)?.team} size={28} /></span>
                        <span className="truncate font-medium">{byId.get(l.sleeperId)?.name}</span>
                      </>
                    ) : (
                      <span className="text-zinc-500">empty</span>
                    )}
                  </span>
                  <span className="shrink-0 font-mono text-sm text-zinc-300">{l.fpg.toFixed(1)}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className="fcf-card p-4">
            <h2 className="fcf-h2 fcf-h2-sm">Age profile (dynasty value by age)</h2>
            <BarChart data={ageProfile} label="Dynasty value by age group" format="int" />
          </section>
          <section className="fcf-card p-4">
            <h2 className="fcf-h2 fcf-h2-sm">Draft picks</h2>
            <ul className="divide-y divide-white/5 text-sm">
              {team.picks.map((p) => (
                <li key={`${p.season}-${p.round}-${p.originalRosterId}`} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block font-medium">{p.label}</span>
                    <span className="block truncate text-xs text-zinc-500">
                      {p.originalRosterId === team.rosterId ? "Own pick" : `Via ${league.nameByRoster[p.originalRosterId]}`}
                      {` · slotted by ${p.basis}`}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono font-semibold">{p.value.toLocaleString()}</span>
                </li>
              ))}
              {team.picks.length === 0 && <li className="text-zinc-500">No picks owned</li>}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
