/** NBA team reference data: official team IDs (for logo URLs), names and brand colors. */

interface TeamInfo {
  id: number;
  name: string; // nickname, e.g. "Spurs"
  /** Background color for the player header (team primary, darkened where the primary is too light for white text). */
  color: string;
}

const TEAMS: Record<string, TeamInfo> = {
  ATL: { id: 1610612737, name: "Hawks", color: "#C8102E" },
  BOS: { id: 1610612738, name: "Celtics", color: "#007A33" },
  BKN: { id: 1610612751, name: "Nets", color: "#2B2B2B" },
  CHA: { id: 1610612766, name: "Hornets", color: "#1D1160" },
  CHI: { id: 1610612741, name: "Bulls", color: "#CE1141" },
  CLE: { id: 1610612739, name: "Cavaliers", color: "#860038" },
  DAL: { id: 1610612742, name: "Mavericks", color: "#00538C" },
  DEN: { id: 1610612743, name: "Nuggets", color: "#0E2240" },
  DET: { id: 1610612765, name: "Pistons", color: "#C8102E" },
  GSW: { id: 1610612744, name: "Warriors", color: "#1D428A" },
  HOU: { id: 1610612745, name: "Rockets", color: "#1F1F22" }, // team black: the red logo vanishes on red
  IND: { id: 1610612754, name: "Pacers", color: "#002D62" },
  LAC: { id: 1610612746, name: "Clippers", color: "#C8102E" },
  LAL: { id: 1610612747, name: "Lakers", color: "#552583" },
  MEM: { id: 1610612763, name: "Grizzlies", color: "#12173F" },
  MIA: { id: 1610612748, name: "Heat", color: "#98002E" },
  MIL: { id: 1610612749, name: "Bucks", color: "#00471B" },
  MIN: { id: 1610612750, name: "Timberwolves", color: "#0C2340" },
  NOP: { id: 1610612740, name: "Pelicans", color: "#0C2340" },
  NYK: { id: 1610612752, name: "Knicks", color: "#006BB6" },
  OKC: { id: 1610612760, name: "Thunder", color: "#007AC1" },
  ORL: { id: 1610612753, name: "Magic", color: "#0077C0" },
  PHI: { id: 1610612755, name: "76ers", color: "#006BB6" },
  PHX: { id: 1610612756, name: "Suns", color: "#1D1160" },
  POR: { id: 1610612757, name: "Trail Blazers", color: "#E03A3E" },
  SAC: { id: 1610612758, name: "Kings", color: "#5A2D81" },
  SAS: { id: 1610612759, name: "Spurs", color: "#3A4047" },
  TOR: { id: 1610612761, name: "Raptors", color: "#231F20" }, // team black: the red logo vanishes on red
  UTA: { id: 1610612762, name: "Jazz", color: "#16161A" }, // black: the dark purple logo is lost on navy
  WAS: { id: 1610612764, name: "Wizards", color: "#002B5C" },
};
const ALIASES: Record<string, string> = { GS: "GSW", NO: "NOP", NY: "NYK", SA: "SAS", PHO: "PHX", UTAH: "UTA", WSH: "WAS", BRK: "BKN", CHO: "CHA" };

export function teamInfo(team: string | null | undefined): (TeamInfo & { abbr: string }) | null {
  if (!team) return null;
  const abbr = ALIASES[team.toUpperCase()] ?? team.toUpperCase();
  const t = TEAMS[abbr];
  return t ? { ...t, abbr } : null;
}

/** Official NBA logo (SVG) for a team abbreviation, or null. */
export function teamLogoUrl(team: string | null | undefined): string | null {
  const t = teamInfo(team);
  return t ? `https://cdn.nba.com/logos/nba/${t.id}/primary/L/logo.svg` : null;
}

/**
 * Bright, chart-safe version of each team's signature color (visible as a line/bar on the dark
 * #09090b chart surface). Free agents and unknown teams get neutral gray.
 */
const CHART_COLORS: Record<string, string> = {
  ATL: "#E8474C", BOS: "#2DB563", BKN: "#D4D4D8", CHA: "#1FB5C4", CHI: "#E8364F",
  CLE: "#D0507A", DAL: "#3A8EE0", DEN: "#FEC524", DET: "#E8364F", GSW: "#FFC72C",
  HOU: "#E8364F", IND: "#FDBB30", LAC: "#3A8EE0", LAL: "#9B6FD6", MEM: "#7D9BD1",
  MIA: "#E0304F", MIL: "#2FA862", MIN: "#4A93DB", NOP: "#C9A86A", NYK: "#F58426",
  OKC: "#2F9BE8", ORL: "#2F95E3", PHI: "#3A85E0", PHX: "#F06A2A", POR: "#E8474C",
  SAC: "#9B6FD6", SAS: "#C4CED4", TOR: "#E8364F", UTA: "#9B6FD6", WAS: "#E8475C",
};
export const FREE_AGENT_CHART_COLOR = "#A1A1AA";

export function teamChartColor(team: string | null | undefined): string {
  const t = teamInfo(team);
  return (t && CHART_COLORS[t.abbr]) ?? FREE_AGENT_CHART_COLOR;
}
