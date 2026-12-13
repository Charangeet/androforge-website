"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { finalAwardLabels, type TeamFinalResults as TeamPublication } from "@/lib/final-results";
import { api } from "@/lib/frontend";

export function TeamFinalResults() {
  const [publication, setPublication] = useState<TeamPublication>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void api<{ publication: TeamPublication }>("round/final-results", { signal: controller.signal, cache: "no-store" })
      .then(value => { if (!controller.signal.aborted) setPublication(value.publication); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt]);

  if (failed) return <section className="panel stack">
    <p role="alert">Could not load final results.</p>
    <button type="button" className="button secondary compact" onClick={() => { setFailed(false); setAttempt(value => value + 1); }}>Try again</button>
  </section>;
  if (publication === undefined) return <p className="panel" role="status">Loading your final result…</p>;
  if (!publication) return <p className="panel">Final results are awaiting publication.</p>;

  const { result } = publication;
  const awards = result ? finalAwardLabels(result) : [];
  return <section className="panel stack">
    {result ? <>
      <h2>{result.project}</h2>
      <dl>
        <dt>Overall rank</dt><dd>{result.rank}</dd>
        <dt>Final score</dt><dd>{result.score.toFixed(2)} / 100</dd>
        {result.track && <><dt>Track</dt><dd>{result.track}</dd></>}
      </dl>
      {awards.length > 0 && <p><strong>{awards.join(" · ")}</strong></p>}
    </> : <p>Your team has no ranked final submission.</p>}
    <Link href="/winners">View the public winners</Link>
  </section>;
}
