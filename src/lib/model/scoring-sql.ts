/**
 * Turn a Sleeper scoring_settings map into a SQL expression that computes one
 * game's fantasy points from a "PlayerGameLog" row (aliased as g).
 */

/** Sleeper scoring key -> SQL over the game-log row. */
const STAT_SQL: Record<string, string> = {
  pts: "g.pts",
  reb: "g.reb",
  oreb: "g.oreb",
  dreb: "g.dreb",
  ast: "g.ast",
  stl: "g.stl",
  blk: "g.blk",
  to: "g.tov",
  tpm: "g.fg3m",
  tpa: "g.fg3a",
  tpmi: "(g.fg3a - g.fg3m)",
  fgm: "g.fgm",
  fga: "g.fga",
  fgmi: "(g.fga - g.fgm)",
  ftm: "g.ftm",
  fta: "g.fta",
  ftmi: "(g.fta - g.ftm)",
  pf: "g.pf",
  dd: "g.dd2",
  td: "g.td3",
};

const BONUS_STAT: Record<string, string> = { pt: "g.pts", reb: "g.reb", ast: "g.ast", stl: "g.stl", blk: "g.blk" };
const BONUS_KEY = /^bonus_(pt|reb|ast|stl|blk)_(\d+)p$/;

/** Keys we can't compute from box scores (technical / flagrant fouls). They're ignored. */
export const UNSUPPORTED_KEYS = new Set(["tf", "ff"]);

export function fantasyPointsSql(scoring: Record<string, number>): { sql: string; ignored: string[] } {
  const terms: string[] = [];
  const ignored: string[] = [];
  for (const [key, weight] of Object.entries(scoring)) {
    if (!weight || !Number.isFinite(weight)) continue;
    const w = Number(weight);
    if (STAT_SQL[key]) {
      terms.push(`(${STAT_SQL[key]})::float8 * ${w}`);
      continue;
    }
    const bonus = BONUS_KEY.exec(key);
    if (bonus) {
      terms.push(`(CASE WHEN ${BONUS_STAT[bonus[1]]} >= ${Number(bonus[2])} THEN ${w} ELSE 0 END)`);
      continue;
    }
    ignored.push(key);
  }
  return { sql: terms.length ? terms.join(" + ") : "0", ignored };
}

/** Same scoring applied to a plain stat line in JS (used by tests and per-game displays). */
export function fantasyPoints(
  line: { pts: number; reb: number; oreb?: number; dreb?: number; ast: number; stl: number; blk: number;
    tov: number; fg3m: number; fg3a: number; fgm: number; fga: number; ftm: number; fta: number;
    pf?: number; dd2: number; td3: number },
  scoring: Record<string, number>,
): number {
  const v: Record<string, number> = {
    pts: line.pts, reb: line.reb, oreb: line.oreb ?? 0, dreb: line.dreb ?? 0, ast: line.ast,
    stl: line.stl, blk: line.blk, to: line.tov, tpm: line.fg3m, tpa: line.fg3a,
    tpmi: line.fg3a - line.fg3m, fgm: line.fgm, fga: line.fga, fgmi: line.fga - line.fgm,
    ftm: line.ftm, fta: line.fta, ftmi: line.fta - line.ftm, pf: line.pf ?? 0, dd: line.dd2, td: line.td3,
  };
  let total = 0;
  for (const [key, w] of Object.entries(scoring)) {
    if (!w) continue;
    if (key in v) total += v[key] * w;
    const bonus = BONUS_KEY.exec(key);
    if (bonus) {
      const stat = { pt: line.pts, reb: line.reb, ast: line.ast, stl: line.stl, blk: line.blk }[bonus[1]]!;
      if (stat >= Number(bonus[2])) total += w;
    }
  }
  return total;
}
