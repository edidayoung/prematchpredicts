/** Shapes and wording shared by the Today and Picks pages. */

export type SlatePick = {
  id: string;
  slate_id: string;
  home_team: string;
  away_team: string;
  league: string;
  kickoff: string;
  market: string;
  selection: string;
  odds: number;
  status: string;
  reason?: string | null;
  confidence?: number | null;
  bookmaker_count?: number | null;
};

export type Slate = {
  id: string;
  slate_date: string;
  total_odds: number;
  status: string;
  profit?: number | null;
  api_called?: boolean | null;
  created_at?: string;
};

/** A Support or Combo slip: the day's slate and its legs. */
export type SlateDay = { slate: Slate; picks: SlatePick[] };

/** "Florida Panthers vs Nashville Predators": the home team first, in every sport. */
export const matchName = (home: string, away: string) => `${home} vs ${away}`;

/** "+₦1,322" / "−₦100" */
export const money = (n: number) =>
  `${n < 0 ? "−" : "+"}₦${Math.abs(Math.round(n)).toLocaleString("en-NG")}`;

export const RESULT: Record<string, { label: string; tone: string }> = {
  won: { label: "Won", tone: "good" },
  lost: { label: "Lost", tone: "bad" },
  push: { label: "Push", tone: "mute" },
  // Stake returned: shown as Push, whether it was saved as "push" or "void"
  void: { label: "Push", tone: "mute" },
  pending: { label: "Waiting", tone: "warn" },
};
