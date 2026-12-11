export type FinalResult = {
  project: string;
  track: string | null;
  rank: number;
  score: number;
  overall_place: number | null;
  track_winner: boolean;
};

export type TeamFinalResults = { published_at: string; result: FinalResult | null } | null;

export type PublicWinner = Pick<FinalResult, "project" | "track" | "overall_place" | "track_winner"> & { name: string };
export type PublicFinalWinners = { published_at: string; winners: PublicWinner[] } | null;

export type FinalCandidate = {
  team_id: string;
  reference: string;
  name: string;
  track: string | null;
  project: string;
  assigned: number;
  finalized: number;
  score: number | null;
};

export type FinalResultsReview = {
  fingerprint: string;
  blocker: string | null;
  candidates: FinalCandidate[];
  approval: {
    revision: string;
    approved_at: string;
    published_at: string | null;
    current: boolean;
    tie_reason: string | null;
    results: (FinalResult & { team_id: string; name: string })[];
    emails_queued: number;
    emails_sent: number;
  } | null;
};

export const finalResultMessages: Record<string, string> = {
  submissions_open: "Configure and close the final submission window before approving results.",
  judging_open: "Configure and close final judging before approving results.",
  no_final_submissions: "There are no eligible final submissions to rank.",
  judging_incomplete: "Every eligible team needs at least one judge, and all assigned judges must finalize scores for the latest submission.",
  review_changed: "The ranking or approval changed. Refresh and review the current results.",
  already_published: "Final results have already been published.",
  rank_every_team_once: "Rank every eligible team exactly once.",
  scores_out_of_order: "Rank teams by score. Only tied teams can be reordered.",
  tie_reason_required: "Record how the tied scores were resolved.",
  invalid_awards: "Choose a valid number of overall awards.",
  invalid_judging_close: "Configure final judging and choose a new close time later than both the current close and now.",
  reason_required: "Record the reason for extending final judging.",
};

export const overallAwardLabels = ["1st overall", "2nd overall", "3rd overall"] as const;

export function finalAwardLabels(result: Pick<FinalResult, "overall_place" | "track" | "track_winner">) {
  const labels: string[] = [];
  if (result.overall_place) labels.push(overallAwardLabels[result.overall_place - 1]);
  if (result.track_winner && result.track) labels.push(result.track + " winner");
  return labels;
}
