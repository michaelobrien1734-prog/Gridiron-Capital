import type { SleeperLeague } from "@/lib/sleeper/types";

export type ScoringTypeName = "POINTS" | "H2H_CATEGORIES" | "ROTO";

const CATEGORY_KEY = /(_pct|pct$|^fgp$|^ftp$|^cat_)/i;

/**
 * Detect points vs category scoring.
 *
 * Verified: a points league exposes non-zero numeric weights in scoring_settings
 * and no scoring-type flag in settings. NOT yet verified against a real Sleeper
 * category league, so we check several plausible signals and fall back to POINTS.
 */
export function detectScoringType(
  league: Pick<SleeperLeague, "scoring_settings" | "settings">,
): ScoringTypeName {
  const s = league.settings ?? {};
  const explicit = String(s.scoring_type ?? s.scoring_mode ?? "").toLowerCase();
  if (explicit.includes("roto")) return "ROTO";
  if (explicit.includes("cat")) return "H2H_CATEGORIES";

  const scoring = league.scoring_settings ?? {};
  const keys = Object.keys(scoring);
  if (keys.some((k) => CATEGORY_KEY.test(k) && scoring[k] !== 0)) return "H2H_CATEGORIES";

  const nonZero = keys.filter((k) => scoring[k] !== 0);
  if (keys.length > 0 && nonZero.length === 0) return "H2H_CATEGORIES";
  return "POINTS";
}

const LABELS: Record<string, string> = {
  pts: "PTS", reb: "REB", ast: "AST", stl: "STL", blk: "BLK", to: "TO",
  tpm: "3PM", tpa: "3PA", fgm: "FGM", fga: "FGA", ftm: "FTM", fta: "FTA",
  dd: "Double-double", td: "Triple-double", bonus_pt_40p: "40+ pt bonus",
  bonus_pt_50p: "50+ pt bonus", tf: "Tech foul", ff: "Flagrant foul",
};

/** Human-readable summary of non-zero scoring weights. */
export function describeScoring(scoring: Record<string, number>): string[] {
  return Object.entries(scoring)
    .filter(([, v]) => v !== 0)
    .map(([k, v]) => `${LABELS[k] ?? k} ${v > 0 ? "+" : ""}${v}`);
}
