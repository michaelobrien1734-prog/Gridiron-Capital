import type { Metadata } from "next";
import { RankingsView } from "@/components/RankingsView";

export const metadata: Metadata = {
  title: "Dynasty Football Rankings (Updated Daily)",
  description:
    "Dynasty fantasy football rankings for every NFL QB, RB, WR and TE, updated every morning. Five-year values from per-snap production, role, position age curves and injury history, in 1QB and superflex, by position and tier, plus redraft rankings.",
  alternates: { canonical: "/rankings" },
};

export default async function RankingsPage({ searchParams }: PageProps<"/rankings">) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  return <RankingsView params={{ mode: one(sp.mode), view: one(sp.view), league: one(sp.league), format: one(sp.format) }} />;
}
