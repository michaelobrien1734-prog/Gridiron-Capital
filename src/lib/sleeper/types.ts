// Typed shapes of the Sleeper NFL API responses we use.
// Same shapes as the NBA API (verified 2026-11-19); NFL player IDs checked 2026-12-15.

export interface SleeperNflState {
  season: string;
  previous_season: string;
  season_type: string;
  week: number;
}

export interface SleeperUser {
  user_id: string;
  username?: string;
  display_name: string;
  avatar: string | null;
}

export interface SleeperLeague {
  league_id: string;
  name: string;
  season: string;
  status: string; // pre_draft | drafting | in_season | complete
  sport: string;
  total_rosters: number;
  roster_positions: string[];
  scoring_settings: Record<string, number>;
  settings: Record<string, unknown> & {
    type?: number; // 0 redraft, 1 keeper, 2 dynasty
    taxi_slots?: number;
    reserve_slots?: number;
    draft_rounds?: number;
    playoff_week_start?: number;
    start_week?: number;
    leg?: number;
  };
  previous_league_id: string | null;
  draft_id: string | null;
  avatar: string | null;
}

export interface SleeperRoster {
  roster_id: number;
  owner_id: string | null;
  co_owners: string[] | null;
  players: string[] | null;
  starters: string[] | null;
  reserve: string[] | null;
  taxi: string[] | null;
  settings: {
    wins?: number;
    losses?: number;
    ties?: number;
    fpts?: number;
    fpts_decimal?: number;
  } | null;
}

export interface SleeperLeagueUser {
  user_id: string;
  display_name: string;
  avatar: string | null;
  is_owner?: boolean | null;
  metadata: { team_name?: string; avatar?: string } | null;
}

export interface SleeperTradedPick {
  season: string;
  round: number;
  roster_id: number; // original owner
  owner_id: number; // current owner (a roster_id)
  previous_owner_id: number;
}

export interface SleeperTransaction {
  transaction_id: string;
  type: string;
  status: string;
  created: number; // ms epoch
  leg: number;
  roster_ids: number[];
  adds: Record<string, number> | null;
  drops: Record<string, number> | null;
  draft_picks: { season: string; round: number; roster_id: number; owner_id: number; previous_owner_id: number }[] | null;
}

export interface SleeperMatchup {
  roster_id: number;
  matchup_id: number | null;
  points: number | null;
}

export interface SleeperBracketGame {
  r: number; // round
  m: number; // match id
  t1: number | null;
  t2: number | null;
  w: number | null;
  l: number | null;
  p?: number; // place decided by this game (1 = championship)
}

export interface SleeperDraft {
  draft_id: string;
  season: string;
  status: string;
  type: string;
  settings: { rounds?: number } | null;
  slot_to_roster_id: Record<string, number> | null;
}

export interface SleeperDraftPick {
  round: number;
  pick_no: number;
  draft_slot: number;
  roster_id: number;
  player_id: string;
}

export interface SleeperPlayer {
  player_id: string;
  full_name?: string;
  first_name?: string;
  last_name?: string;
  team?: string | null;
  position?: string | null;
  fantasy_positions?: string[] | null;
  birth_date?: string | null;
  years_exp?: number | null;
  status?: string | null;
  injury_status?: string | null;
  injury_body_part?: string | null;
  injury_notes?: string | null;
  injury_start_date?: string | null;
  news_updated?: number | null; // ms epoch
  depth_chart_position?: string | null;
  depth_chart_order?: number | null;
  number?: number | string | null; // jersey number
  height?: string | null; // inches, as a string
  weight?: string | null; // lbs, as a string
  active?: boolean;
  search_rank?: number | null;
  gsis_id?: string | null;
  espn_id?: number | string | null;
  yahoo_id?: number | string | null;
}
