import { GLYPHS, PageHero } from "@/components/PageHero";
import Link from "next/link";
import { notFound } from "next/navigation";
import { OutlookKey } from "@/components/OutlookKey";
import { PowerRankings } from "@/components/PowerRankings";
import { RefreshButton } from "@/components/RefreshButton";
import { getLeagueView } from "@/lib/league/queries";
import { describeSlots } from "@/lib/league/roster-slots";
import { describeScoring } from "@/lib/league/scoring";
import { timeAgo } from "@/lib/format";

const SCORING_LABEL = { POINTS: "Points", H2H_CATEGORIES: "H2H Categories", ROTO: "Roto" } as const;

export default async function LeaguePage({ params }: PageProps<"/league/[leagueId]">) {
  const { leagueId } = await params;
  const league = await getLeagueView(leagueId);
  if (!league) notFound();

  return (
    <div className="space-y-6">
      <PageHero eyebrow="League HQ" title={league.name} glyph={GLYPHS.league} aside={
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/trade?league=${league.id}`} className="rounded-md bg-orange-500 px-3 py-1.5 text-sm font-medium text-zinc-950 hover:bg-orange-400">
            Trade calculator
          </Link>
          <Link href={`/simulator?league=${league.id}`} className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm hover:border-orange-400">
            Title odds
          </Link>
          <RefreshButton leagueId={league.id} />
        </div>
      }>
          <p className="text-sm text-zinc-400">
            {league.season} · {league.teams.length} teams · {league.dynasty ? "Dynasty" : "Redraft/Keeper"} ·{" "}
            {SCORING_LABEL[league.scoringType]} · synced {timeAgo(league.lastSyncedAt)}
          </p>
          <p className="text-sm text-zinc-400">Roster: {describeSlots(league.slotCounts)}</p>
          {league.scoringType === "POINTS" && (
            <p className="text-xs text-zinc-500">Scoring: {describeScoring(league.scoringSettings).join(", ")}</p>
          )}
      </PageHero>

      <section className="space-y-2">
        <h2 className="fcf-h2">Power rankings</h2>
        <PowerRankings leagueId={league.id} teams={league.teams} />
        <OutlookKey teams={league.teams.length} />
      </section>

    </div>
  );
}
