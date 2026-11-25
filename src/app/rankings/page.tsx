import type { Metadata } from "next";
import { RankingsView } from "@/components/RankingsView";

export const metadata: Metadata = { title: "Dynasty rankings" };

export default async function RankingsPage({ searchParams }: PageProps<"/rankings">) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  return <RankingsView params={{ mode: one(sp.mode), view: one(sp.view), league: one(sp.league), format: one(sp.format) }} />;
}
