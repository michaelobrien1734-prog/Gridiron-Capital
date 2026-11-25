import { notFound } from "next/navigation";
import { RankingsView } from "@/components/RankingsView";
import { POSITIONS } from "@/lib/model/rankings";

export default async function PositionRankingsPage({ params, searchParams }: PageProps<"/rankings/[position]">) {
  const [{ position }, sp] = await Promise.all([params, searchParams]);
  if (!(POSITIONS as readonly string[]).includes(position.toUpperCase())) notFound();
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  return (
    <RankingsView params={{ position, mode: one(sp.mode), view: one(sp.view), league: one(sp.league), format: one(sp.format) }} />
  );
}
