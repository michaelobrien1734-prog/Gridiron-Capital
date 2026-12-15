/** Auto-written strengths / risks from the numbers. Pure function. */

export interface InsightSeason {
  season: string;
  team: string | null;
  gp: number;
  teamGames: number;
  /** Average share of offensive snaps (0..1). */
  snapPct: number | null;
  fpg: number;
  targetShare: number | null;
  ypc: number | null;
  ypa: number | null;
}

export interface InsightInput {
  position: string;
  role: { snapNow: number; gamesPlayed: number | null; depthPosition: string | null; depthOrder: number | null; blockers: string[] } | null;
  compNames: string[];
  injuryNote: string | null;
  projectedSnap: number[];
  age: number | null;
  /** Most recent first; current season included if it has games. */
  seasons: InsightSeason[];
  projectionMid: number[];
  availability: number;
  baselineRank: number | null; // rank of baseline FP/G at his position
  injuryStatus: string | null;
  draftPick: number | null;
  isRookie: boolean;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const f1 = (x: number) => x.toFixed(1);

/** Ages where each position's decline usually starts, and where it gets steep. */
const AGE_WALL: Record<string, { peakEnd: number; steep: number; youngUpTo: number }> = {
  QB: { peakEnd: 33, steep: 36, youngUpTo: 25 },
  RB: { peakEnd: 26, steep: 28, youngUpTo: 23 },
  WR: { peakEnd: 28, steep: 31, youngUpTo: 24 },
  TE: { peakEnd: 29, steep: 32, youngUpTo: 25 },
};

/** "Starter" thresholds by position (positional FP/G rank). */
const STARTER_RANK: Record<string, { elite: number; starter: number }> = {
  QB: { elite: 6, starter: 15 },
  RB: { elite: 8, starter: 24 },
  WR: { elite: 10, starter: 36 },
  TE: { elite: 4, starter: 12 },
};

export function buildInsights(i: InsightInput): { strengths: string[]; risks: string[] } {
  const strengths: string[] = [];
  const risks: string[] = [];
  const meaningful = i.seasons.filter((s) => s.gp >= 4);
  const [latest, prior] = meaningful;
  const y1 = i.projectionMid[0];
  const y5 = i.projectionMid[i.projectionMid.length - 1];
  const pos = i.position;
  const ranks = STARTER_RANK[pos] ?? { elite: 10, starter: 30 };
  const wall = AGE_WALL[pos] ?? AGE_WALL.WR;

  // Production
  if (i.baselineRank != null && i.baselineRank <= ranks.elite) strengths.push(`Elite producer: a top-${ranks.elite} ${pos} by projected points (${f1(y1)} FP/G).`);
  else if (i.baselineRank != null && i.baselineRank <= ranks.starter) strengths.push(`Weekly fantasy starter at ${pos} (${f1(y1)} FP/G projected).`);

  // Age curve, by position
  if (i.age != null) {
    if (i.age <= wall.youngUpTo && y5 > y1 * 1.05) strengths.push(`Age ${i.age} with growth ahead: projected ${f1(y1)} → ${f1(y5)} FP/G by Year 5.`);
    else if (i.age >= wall.steep) risks.push(`Age ${i.age}: in the steep part of the ${pos} decline curve (projected ${f1(y1)} → ${f1(y5)} FP/G by Year 5).`);
    else if (i.age > wall.peakEnd) risks.push(`Age ${i.age}: past the typical ${pos} peak; decline projected.`);
    else if (i.age > wall.youngUpTo) strengths.push(`Age ${i.age}: in his prime window for a ${pos}.`);
  }

  // Role trend
  if (latest && prior) {
    if (latest.snapPct != null && prior.snapPct != null) {
      const d = latest.snapPct - prior.snapPct;
      if (d >= 0.1) strengths.push(`Role growing: ${pct(prior.snapPct)} → ${pct(latest.snapPct)} of snaps (${prior.season} → ${latest.season}).`);
      if (d <= -0.1) risks.push(`Role shrinking: ${pct(prior.snapPct)} → ${pct(latest.snapPct)} of snaps (${prior.season} → ${latest.season}).`);
    }
    if (latest.targetShare != null && prior.targetShare != null && (pos === "WR" || pos === "TE" || pos === "RB")) {
      const d = latest.targetShare - prior.targetShare;
      if (d >= 0.04) strengths.push(`Target share rising: ${pct(prior.targetShare)} → ${pct(latest.targetShare)}.`);
      if (d <= -0.04) risks.push(`Target share falling: ${pct(prior.targetShare)} → ${pct(latest.targetShare)}.`);
    }
    if (latest.team && prior.team && latest.team !== prior.team) {
      risks.push(`New team: moved from ${prior.team} to ${latest.team}; past production may not carry over.`);
    }
  }

  // Usage / efficiency
  if (latest?.targetShare != null && (pos === "WR" || pos === "TE")) {
    if (latest.targetShare >= 0.25) strengths.push(`Alpha target share: ${pct(latest.targetShare)} of his team's targets.`);
  }
  if (pos === "RB" && latest?.targetShare != null && latest.targetShare >= 0.12) strengths.push(`Pass-game role: ${pct(latest.targetShare)} target share adds a weekly floor.`);
  if (pos === "RB" && latest?.ypc != null) {
    if (latest.ypc >= 5) strengths.push(`Efficient runner: ${f1(latest.ypc)} yards per carry.`);
    if (latest.ypc < 3.8) risks.push(`Inefficient runner: ${f1(latest.ypc)} yards per carry could cost touches.`);
  }
  if (pos === "QB" && latest?.ypa != null) {
    if (latest.ypa >= 8) strengths.push(`Efficient passer: ${f1(latest.ypa)} yards per attempt.`);
    if (latest.ypa < 6.3) risks.push(`Inefficient passer: ${f1(latest.ypa)} yards per attempt puts the job at risk.`);
  }

  // Availability
  if (i.availability >= 0.93 && meaningful.length >= 2) strengths.push(`Durable: played ${pct(i.availability)} of team games recently.`);
  else if (i.availability < 0.75 && i.seasons.length > 0) risks.push(`Missed games: played only ${pct(i.availability)} of team games recently.`);

  if (i.injuryNote) risks.push(`Injury: ${i.injuryNote}.`);
  else if (i.injuryStatus) risks.push(`Currently listed: ${i.injuryStatus}.`);

  // Role and opportunity: how the team uses him now, and who's in the way.
  if (i.role) {
    const { depthOrder, depthPosition, blockers, snapNow } = i.role;
    if (depthOrder === 1 && snapNow >= 70) strengths.push(`Clear starter: #1 on the depth chart, ${snapNow.toFixed(0)}% of snaps.`);
    else if (depthOrder && depthOrder >= 3 && snapNow < 30) {
      risks.push(`Buried on the depth chart (#${depthOrder} at ${depthPosition}, ${snapNow.toFixed(0)}% of snaps); value depends on opportunity opening up.`);
    }
    const y3 = i.projectedSnap[2];
    if (y3 != null && y3 - snapNow >= 15) strengths.push(`Comparable players earned a bigger role: projected ${snapNow.toFixed(0)}% → ${y3.toFixed(0)}% of snaps by Year 3.`);
    if (blockers.length) risks.push(`Positional logjam: ${blockers.join(", ")} ahead of him at ${pos}.`);
  }
  if (i.compNames.length >= 3) strengths.push(`Historical comps by size, speed and role: ${i.compNames.slice(0, 3).join(", ")}.`);

  // Sample size
  const totalGames = i.seasons.reduce((n, s) => n + s.gp, 0);
  if (totalGames < 10) {
    risks.push(
      i.isRookie
        ? `Rookie with a small NFL sample; projection leans on draft capital${i.draftPick ? ` (#${i.draftPick} overall)` : ""} and size/speed.`
        : "Limited NFL sample: projection is uncertain.",
    );
  }

  return { strengths, risks };
}
