import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { database } from "@/lib/backend";
import { publicFinalWinners } from "@/lib/final-results-backend";
import { overallAwardLabels } from "@/lib/final-results";
import { EventNav } from "../event-nav";

export const metadata: Metadata = { title: "Winners | AndroForge ’27" };

export default async function WinnersPage() {
  await connection();
  const publication = process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY ? await publicFinalWinners(database()) : null;
  const overall = publication?.winners.flatMap(winner => winner.overall_place === null ? [] :
    [{ ...winner, award: overallAwardLabels[winner.overall_place - 1] }]) ?? [];
  const tracks = publication?.winners.filter(winner => winner.track_winner) ?? [];

  return <><EventNav /><main className="shell section stack">
    <h1>AndroForge ’27 winners</h1>
    {publication ? <>
      <section className="stack" aria-labelledby="overall-winners">
        <h2 id="overall-winners">Overall winners</h2>
        <div className="field-grid">{overall.map(winner => <article className="panel stack" key={winner.overall_place}>
          <h3>{winner.award}</h3>
          <p><strong>{winner.name}</strong><br />{winner.project}</p>
          {winner.track && <p>{winner.track}</p>}
        </article>)}</div>
      </section>
      {tracks.length > 0 && <section className="stack" aria-labelledby="track-winners">
        <h2 id="track-winners">Track winners</h2>
        <div className="field-grid">{tracks.map(winner => <article className="panel stack" key={winner.track}>
          <h3>{winner.track}</h3>
          <p><strong>{winner.name}</strong><br />{winner.project}</p>
        </article>)}</div>
      </section>}
      <Link href="/login?next=final-results">View your team’s result</Link>
    </> : <p className="panel">Final results are awaiting publication.</p>}
  </main></>;
}
