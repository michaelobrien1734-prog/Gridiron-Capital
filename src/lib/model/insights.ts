/** Auto-written strengths / risks from the numbers. Pure function. */

export interface InsightSeason {
  season: string;
  team: string | null;
  gp: number;
  teamGames: number;
  mpg: number;
  fpg: number;
  usgPct: number | null;
  tsPct: number | null;
}

export interface InsightInput {
  role: { mpgNow: number; gamesStarted: number | null; gamesPlayed: number | null; depthPosition: string | null; depthOrder: number | null; blockers: string[] } | null;
  compNames: string[];
  injuryNote: string | null;
  projectedMpg: number[];
  age: number | null;
  /** Most recent first; current season included if it has games. */
  seasons: InsightSeason[];
  projectionMid: number[];
  availability: number;
  baselineRank: number | null; // rank of baseline FP/G among ranked players
  injuryStatus: string | null;
  draftPick: number | null;
  isRookie: boolean;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const f1 = (x: number) => x.toFixed(1);

export function buildInsights(i: InsightInput): { strengths: string[]; risks: string[] } {
  const strengths: string[] = [];
  const risks: string[] = [];
  const meaningful = i.seasons.filter((s) => s.gp >= 10);
  const [latest, prior] = meaningful;
  const y1 = i.projectionMid[0];
  const y5 = i.projectionMid[i.projectionMid.length - 1];

  // Production
  if (i.baselineRank != null && i.baselineRank <= 25) strengths.push(`Elite producer: top-${i.baselineRank <= 10 ? 10 : 25} fantasy baseline (${f1(y1)} FP/G projected this season).`);
  else if (i.baselineRank != null && i.baselineRank <= 75) strengths.push(`Proven fantasy starter (${f1(y1)} FP/G projected this season).`);

  // Age curve
  if (i.age != null) {
    if (i.age <= 23 && y5 > y1 * 1.05) strengths.push(`Age ${i.age} with growth ahead: projected ${f1(y1)} → ${f1(y5)} FP/G by Year 5.`);
    else if (i.age >= 32) risks.push(`Age ${i.age}: in the steep part of the decline curve (projected ${f1(y1)} → ${f1(y5)} FP/G by Year 5).`);
    else if (i.age >= 30) risks.push(`Age ${i.age}: past the typical peak; gradual decline projected.`);
    else if (i.age >= 25 && i.age <= 29) strengths.push(`Age ${i.age}: in his prime window.`);
  }

  // Minutes / usage trend
  if (latest && prior) {
    const dMin = latest.mpg - prior.mpg;
    if (dMin >= 3) strengths.push(`Minutes trending up: ${f1(prior.mpg)} → ${f1(latest.mpg)} per game (${prior.season} → ${latest.season}).`);
    if (dMin <= -3) risks.push(`Minutes trending down: ${f1(prior.mpg)} → ${f1(latest.mpg)} per game (${prior.season} → ${latest.season}).`);
    if (latest.usgPct != null && prior.usgPct != null) {
      const dUsg = latest.usgPct - prior.usgPct;
      if (dUsg >= 0.02) strengths.push(`Usage rising: ${pct(prior.usgPct)} → ${pct(latest.usgPct)}.`);
      if (dUsg <= -0.02) risks.push(`Usage falling: ${pct(prior.usgPct)} → ${pct(latest.usgPct)}.`);
    }
    if (latest.team && prior.team && latest.team !== prior.team) {
      risks.push(`Role change: moved from ${prior.team} to ${latest.team}; past production may not carry over.`);
    }
  }

  // Efficiency
  if (latest?.tsPct != null) {
    if (latest.tsPct >= 0.62) strengths.push(`Efficient scorer: ${pct(latest.tsPct)} true shooting.`);
    if (latest.tsPct < 0.52 && latest.mpg >= 20) risks.push(`Inefficient: ${pct(latest.tsPct)} true shooting could cost minutes.`);
  }

  // Availability
  if (i.availability >= 0.9 && meaningful.length >= 2) strengths.push(`Durable: played ${pct(i.availability)} of team games recently.`);
  else if (i.availability < 0.75 && i.seasons.length > 0) risks.push(`Missed games: played only ${pct(i.availability)} of team games recently.`);

  if (i.injuryNote) risks.push(`Injury: ${i.injuryNote}.`);
  else if (i.injuryStatus) risks.push(`Currently listed: ${i.injuryStatus}.`);

  // Role and opportunity: how the team uses him now, and who's in the way.
  if (i.role) {
    const { gamesStarted: gs, gamesPlayed: gp, depthOrder, depthPosition, blockers, mpgNow } = i.role;
    if (gp && gs != null && gp >= 5 && gs / gp >= 0.8) strengths.push(`Locked-in starter: started ${gs} of ${gp} games (${mpgNow.toFixed(1)} min).`);
    else if (depthOrder && depthOrder >= 3 && mpgNow < 18) {
      risks.push(`Buried on the depth chart (#${depthOrder} at ${depthPosition}, ${mpgNow.toFixed(1)} min/game); value depends on opportunity opening up.`);
    }
    const y3 = i.projectedMpg[2];
    if (y3 != null && y3 - mpgNow >= 6) strengths.push(`Comparable players earned a bigger role: projected ${mpgNow.toFixed(0)} → ${y3.toFixed(0)} min/game by Year 3.`);
    if (blockers.length) risks.push(`Positional logjam: ${blockers.join(", ")} ahead of him at his position.`);
  }
  if (i.compNames.length >= 3) strengths.push(`Historical comps by size, athleticism and play style: ${i.compNames.slice(0, 3).join(", ")}.`);

  // Sample size
  const totalGames = i.seasons.reduce((n, s) => n + s.gp, 0);
  if (totalGames < 30) {
    risks.push(
      i.isRookie
        ? `Rookie with a small NBA sample; projection leans on draft slot${i.draftPick ? ` (#${i.draftPick} pick)` : ""}.`
        : "Limited NBA sample: projection is uncertain.",
    );
  }

  return { strengths, risks };
}
