import { MinecraftHotbar } from "./minecraft-hotbar";
import Link from "next/link";
import { connection } from "next/server";
import { publicEventSettings } from "@/lib/backend";
import { publicRoundSettings } from "@/lib/round-backend";
import { criteriaInput, problemsInput, screeningRubric } from "@/lib/round-workflow";
import type { EventContent } from "@/lib/workflow";
import { tracks } from "./event";
import { MinecraftRailwayTimeline } from "./minecraft-railway-timeline";
import { QuestCodex, type CodexCriterion } from "./quest-codex";

export async function publicWorld() {
  await connection();
  let content: EventContent = {};
  let problems: Partial<Record<(typeof tracks)[number], string>> = {};
  let rubric: CodexCriterion[] = screeningRubric.map(([name, weight]) => ({ name, weight }));
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY) {
    try {
      const [site, round] = await Promise.allSettled([
        publicEventSettings.read(), publicRoundSettings.read(),
      ]);
      if (site.status === "fulfilled") content = site.value.content;
      if (round.status === "fulfilled") {
        const settings = round.value;
        const configured = criteriaInput.safeParse(settings.organizer_rubric);
        if (configured.success) rubric = configured.data;
        if (Date.now() >= Date.parse(settings.problems_open_at)) problems = problemsInput.parse(settings.problems);
      }
    } catch {
      // Keep the public landing page available before staging is provisioned.
    }
  }
  return { content, problems, codex: { rubric } };
}

export function EventGuide({ content, codex }: {
  content: EventContent;
  codex: { rubric: CodexCriterion[] };
}) {
  return <>
    <MinecraftRailwayTimeline now={Date.now()} />
    <section className="shell section" id="prizes">
      <article className="panel stack treasure"><h2>Prizes and judging</h2>
        {content.prizes ? <p className="policy-text">{content.prizes}</p> : <p>Prize details will be published here.</p>}
        {content.judging && <><h3>Judging criteria</h3><p className="policy-text">{content.judging}</p></>}
        <Link href="/winners">View final results and winners</Link>
      </article>
    </section>
    <QuestCodex {...codex} />
    <section className="shell section" id="sponsors"><h2>Our sponsors</h2>
      <p className="panel policy-text">{content.sponsors || "Sponsor announcements are pending."}</p>
      {content.judges && <div className="panel stack"><h3>Judges</h3><p className="policy-text">{content.judges}</p></div>}
      {content.mentors && <div className="panel stack"><h3>Mentors</h3><p className="policy-text">{content.mentors}</p></div>}
    </section>
    <section className="shell section faq" id="faq"><h2>Registration FAQ</h2>
      <details><summary>Who can register?</summary><p>Four students from the same university can register together for free.</p></details>
      <details><summary>How do we submit our idea?</summary><p>Paste a Google Drive link to your PDF or PPTX in your team dashboard by 9 January 2027 at 11:59 PM IST. Share the file with andropedia.rmp@gmail.com as a Viewer.</p></details>
      <details><summary>Where does the final take place?</summary><p>Shortlisted, payment-confirmed teams participate in person at SRM Ramapuram.</p></details>
      <details><summary>When do teams pay?</summary><p>Selected teams receive a payment invitation after Round 1 results. Sign in with your team name and private code to see your result and any payment offer.</p></details>
      <details><summary>When can I use my team QR pass?</summary><p>The team leader receives the active entry QR after finance verifies payment.</p></details>
      {content.logistics && <details><summary>Food and accommodation</summary><p className="policy-text">{content.logistics}</p></details>}
      {content.contact && <details><summary>Who can I contact for help?</summary><p className="policy-text">{content.contact}</p></details>}
    </section>
    <section className="shell section panel stack registration-gate" id="registration"><h2>Register your team</h2><p>Round 1 closes on 9 January 2027 at 11:59 PM IST.</p>
      <div className="actions"><Link className="button green" href="/register">Register your team</Link><Link href="/login">Team login</Link></div>
    </section>
  </>;
}

export function WorldFooter({contact}:{contact?:string}) {
  return <footer><div id="support" className="shell footer"><span>Andropedia &middot; SRM Ramapuram</span><p className="policy-text">{contact || <a href="#faq">Registration help and FAQ</a>}</p>
    <nav className="actions" aria-label="Staff access"><Link href="/admin">Staff sign-in</Link><Link href="/judge">Judge sign-in</Link></nav>
  </div><MinecraftHotbar /></footer>;
}
