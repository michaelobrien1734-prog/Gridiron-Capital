/** Recompute player values and write today's snapshots: npm run model:run [-- --top 40] [-- --find "Bijan"] [-- --profile default-sf] */
import "dotenv/config";
import { prisma } from "../src/lib/db";
import { runModel } from "../src/lib/model/run";

async function main() {
  const results = await runModel();
  for (const r of results) {
    console.log(`${r.profile}: ${r.players} players (replacement FP/G: ${r.replacement}; ${r.rookieClass} rookies)`);
  }
  const arg = (name: string) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const top = Number(arg("--top") ?? 0);
  const find = arg("--find");
  if (!top && !find) return;
  const profile = arg("--profile") ?? "default";
  const latest = await prisma.valueSnapshot.findFirst({ where: { profile }, orderBy: { date: "desc" } });
  const rows = await prisma.valueSnapshot.findMany({
    where: { profile, date: latest!.date },
    orderBy: { overallRank: "asc" },
  });
  const players = new Map((await prisma.player.findMany({ where: { sleeperId: { in: rows.map((r) => r.sleeperId) } } })).map((p) => [p.sleeperId, p]));
  const shown = rows.filter((r, i) => (top && i < top) || (find && players.get(r.sleeperId)!.fullName.toLowerCase().includes(find.toLowerCase())));
  for (const r of shown) {
    const p = players.get(r.sleeperId)!;
    const proj = r.projection as { mid: number[]; snap: number[]; rate100: number[] };
    const d = r.details as { compSource: string; comps: { name: string; season: string }[]; role: { blockers: string[] }; injuryNote: string | null };
    console.log(
      `${String(r.overallRank).padStart(3)} ${p.fullName.padEnd(24)} ${r.position.padEnd(2)}${String(r.posRank).padStart(3)} ` +
        `dyn ${String(r.dynastyValue).padStart(5)} red ${String(r.redraftValue).padStart(5)} (#${r.redraftRank}) ` +
        `FP/G ${proj.mid.map((m) => m.toFixed(1)).join(" ")} | snap% ${proj.snap.map((m) => m.toFixed(0)).join(" ")}` +
        (find ? `\n      comps(${d.compSource}): ${d.comps.map((c) => `${c.name} ${c.season}`).join(", ")}${d.role.blockers.length ? ` | blocked by ${d.role.blockers.join(", ")}` : ""}${d.injuryNote ? ` | ${d.injuryNote}` : ""}` : ""),
    );
  }
}

main().finally(() => prisma.$disconnect());
