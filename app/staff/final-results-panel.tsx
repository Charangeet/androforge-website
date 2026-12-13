"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { finalAwardLabels, finalResultMessages, type FinalCandidate, type FinalResultsReview } from "@/lib/final-results";
import { errorMessage, istDate, json } from "@/lib/frontend";
import type { StaffApi } from "./operations";

const endpoint = "round/admin/final-results";

function RankingForm({ review, busy, approve }: {
  review: FinalResultsReview;
  busy: boolean;
  approve: (body: unknown) => Promise<void>;
}) {
  const approved = review.approval?.current ? review.approval : null;
  const [rows, setRows] = useState(() => {
    if (!approved) return review.candidates;
    const ranks = new Map(approved.results.map(row => [row.team_id, row.rank]));
    return [...review.candidates].sort((a, b) => (ranks.get(a.team_id) ?? 0) - (ranks.get(b.team_id) ?? 0));
  });
  const [overallCount, setOverallCount] = useState(approved?.results.filter(row => row.overall_place).length ?? 1);
  const [trackAwards, setTrackAwards] = useState(approved?.results.some(row => row.track_winner) ?? false);
  const [tieReason, setTieReason] = useState(approved?.tie_reason ?? "");
  const tied = (row: FinalCandidate, neighbor?: FinalCandidate) => row.score !== null && row.score === neighbor?.score;
  const hasTies = rows.some((row, index) => tied(row, rows[index + 1]));

  function move(index: number, offset: number) {
    setRows(current => {
      const next = [...current];
      [next[index], next[index + offset]] = [next[index + offset], next[index]];
      return next;
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void approve({ fingerprint: review.fingerprint, ranked: rows.map(row => row.team_id), overallCount, trackAwards, tieReason });
  }

  return <form className="stack" onSubmit={submit}>
    {review.blocker && <p className="notice">{finalResultMessages[review.blocker]}</p>}
    {rows.length > 0 && <div className="table-scroll"><table>
      <thead><tr><th scope="col">Rank</th><th scope="col">Team</th><th scope="col">Finalized scores</th><th scope="col">Score / 100</th>
        {hasTies && !review.blocker && <th scope="col">Tie order</th>}
      </tr></thead>
      <tbody>{rows.map((row, index) => <tr key={row.team_id}>
        <td>{review.blocker ? "—" : index + 1}</td>
        <td>{row.name} <small>{row.reference}</small><br /><small>{row.project}{row.track && " · " + row.track}</small></td>
        <td>{row.finalized} of {row.assigned}</td><td>{row.score?.toFixed(2) ?? "—"}</td>
        {hasTies && !review.blocker && <td>
          {tied(row, rows[index - 1]) && <button className="button secondary compact" type="button" disabled={busy}
            aria-label={"Move " + row.name + " up among tied teams"} onClick={() => move(index, -1)}>Up</button>}
          {tied(row, rows[index + 1]) && <button className="button secondary compact" type="button" disabled={busy}
            aria-label={"Move " + row.name + " down among tied teams"} onClick={() => move(index, 1)}>Down</button>}
        </td>}
      </tr>)}</tbody>
    </table></div>}
    {!review.blocker && <>
      {hasTies && <label className="field">Tie-break decision for the displayed order
        <textarea required maxLength={1000} value={tieReason} onChange={event => setTieReason(event.target.value)} disabled={busy} />
      </label>}
      <label className="field">Number of overall awards
        <select value={overallCount} onChange={event => setOverallCount(Number(event.target.value))} disabled={busy}>
          {Array.from({ length: Math.min(rows.length, 3) }, (_, index) => <option key={index + 1}>{index + 1}</option>)}
        </select>
      </label>
      <label className="check-field"><input type="checkbox" checked={trackAwards} onChange={event => setTrackAwards(event.target.checked)} disabled={busy} />
        Award the highest-ranked team in each represented track, including teams with an overall award.
      </label>
      <button type="submit" className="button green" disabled={busy || (hasTies && !tieReason.trim())}>
        {approved ? "Update approved ranking" : "Approve final ranking"}
      </button>
    </>}
  </form>;
}

export function FinalResultsPanel({ request }: { request: StaffApi }) {
  const [review, setReview] = useState<FinalResultsReview>();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void request<FinalResultsReview>(endpoint, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setReview(value); })
      .catch(failure => { if (!controller.signal.aborted) setError(errorMessage(failure)); });
    return () => controller.abort();
  }, [request, revision]);

  function refresh() {
    setReview(undefined);
    setConfirmed(false);
    setRevision(value => value + 1);
  }

  async function save(action: "approve" | "publish" | "extend-judging", body: unknown) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(endpoint + "/" + action, json(body));
      const messages = {
        approve: "Final ranking approved.",
        publish: "Final results published. Winner emails are queued for delivery.",
        "extend-judging": "Final judging extended. Review and approve the ranking after the new close time.",
      };
      setNotice(messages[action]);
      refresh();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  const approved = review?.approval;
  return <section className="panel stack" aria-labelledby="final-results">
    <h2 id="final-results">Final results and winners</h2>
    {error && <p role="alert" className="error">{error}</p>}
    {notice && <p role="status" className="notice">{notice}</p>}
    {!review && !error && <p role="status">Loading final results…</p>}
    {review && !approved?.published_at && <RankingForm key={review.fingerprint + (approved?.revision ?? "")}
      review={review} busy={busy} approve={body => save("approve", body)} />}
    {review && !approved?.published_at && <details>
      <summary>Extend final judging for missing scores or corrections</summary>
      <form className="stack" onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void save("extend-judging", { closes: String(form.get("closes")) + ":00+05:30", reason: form.get("reason") });
      }}>
        <p>Extending the window clears any existing ranking approval. You can reopen individual evaluations in the scoreboard below.</p>
        <label className="field">New judging close (IST)<input name="closes" type="datetime-local" step="60" required disabled={busy} /></label>
        <label className="field">Reason<textarea name="reason" maxLength={500} required disabled={busy} /></label>
        <button type="submit" className="button secondary" disabled={busy}>Extend judging window</button>
      </form>
    </details>}
    {approved && <section className="stack" aria-label="Approved ranking">
      <h3>{approved.published_at ? "Published ranking" : "Approved ranking"}</h3>
      <p>{approved.published_at ? "Published " + istDate(approved.published_at) : "Approved " + istDate(approved.approved_at)}</p>
      {approved.tie_reason && <p className="policy-text">Tie-break decision: {approved.tie_reason}</p>}
      <div className="table-scroll"><table>
        <thead><tr><th scope="col">Rank</th><th scope="col">Team</th><th scope="col">Score / 100</th><th scope="col">Awards</th></tr></thead>
        <tbody>{approved.results.map(row => <tr key={row.team_id}>
          <td>{row.rank}</td><td>{row.name}</td><td>{row.score.toFixed(2)}</td><td>{finalAwardLabels(row).join(" · ") || "—"}</td>
        </tr>)}</tbody>
      </table></div>
      {approved.published_at ? <>
        <p>Winner emails: {approved.emails_sent} sent, {approved.emails_queued} queued.</p>
        <Link href="/winners">View public winners</Link>
      </> : approved.current ? <>
        <label className="check-field"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={busy} />
          I confirm that this approved ranking is ready to publish and winner emails can be sent.
        </label>
        <button type="button" className="button green" disabled={busy || !confirmed}
          onClick={() => void save("publish", { revision: approved.revision })}>Publish final results</button>
      </> : <p className="notice">The judging data changed. Approve the updated ranking before publishing.</p>}
    </section>}
    <button type="button" className="button secondary compact" disabled={busy} onClick={() => { setError(""); refresh(); }}>Refresh results</button>
  </section>;
}
