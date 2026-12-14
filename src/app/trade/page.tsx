import { isLeagueId } from "@/lib/league/ids";
import { GLYPHS, PageHero } from "@/components/PageHero";
import type { Metadata } from "next";
import { TradeCalculator } from "@/components/TradeCalculator";
import { prisma } from "@/lib/db";
import { getModelConfig } from "@/lib/model/config";

export const metadata: Metadata = {
  title: "Dynasty Basketball Trade Calculator",
  description:
    "Free dynasty fantasy basketball trade calculator. See who wins a trade with stud-adjusted verdicts, draft pick values and how the deal changes your league's power rankings.",
  alternates: { canonical: "/trade" },
};

export default async function TradePage({ searchParams }: PageProps<"/trade">) {
  const sp = await searchParams;
  const leagueId = typeof sp.league === "string" && isLeagueId(sp.league) ? sp.league : null;
  const [cfg, leagues] = await Promise.all([
    getModelConfig(),
    prisma.league.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <div className="space-y-4">
      <PageHero eyebrow="Trade Calculator" title="Win every" accent="trade." glyph={GLYPHS.trade}>
        
        <p className="text-sm text-zinc-400">
          Add what each side gives. Choose a league to trade from real rosters and picks and see power-ranking changes,
          or use &quot;Any players&quot; for a quick check.
        </p>
      </PageHero>
      <TradeCalculator key={leagueId ?? "any"} cfg={cfg} leagues={leagues} leagueId={leagueId} />
    </div>
  );
}
