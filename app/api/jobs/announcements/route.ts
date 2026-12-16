import { z } from "zod";
import { checkJobSecret, database, env, HttpError } from "@/lib/backend";
import { outboundEmail } from "@/lib/outbound-email";

export const runtime = "nodejs";

const deliveries = z.array(z.object({
  id: z.uuid(), lease: z.uuid(), recipient: z.string(), title: z.string(), body: z.string(),
}));
type Delivery = z.infer<typeof deliveries>[number];

async function deliver(message: Delivery, send: Awaited<ReturnType<typeof outboundEmail>>) {
  let problem: string;
  try {
    const response = await send({
      id: message.id,
      recipient: message.recipient,
      subject: message.title,
      textContent: message.body,
    });
    if (response.accepted) return { state: "accepted", problem: null };
    problem = "Email provider returned HTTP " + response.status;
    if (response.status >= 400 && response.status < 500 && ![401, 403, 408, 429].includes(response.status)) {
      return { state: "failed", problem };
    }
  } catch {
    problem = "Email provider response unavailable";
  }
  return { state: "retry", problem };
}

export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  try {
    checkJobSecret(request);
    const db = database();
    const published = await db.rpc("publish_due_announcements");
    if (published.error) throw published.error;
    if (process.env.STAGING_DISABLE_EMAIL === "true") {
      return Response.json({ disabled: true, published: published.data, processed: 0 }, { headers });
    }
    const send = await outboundEmail(env);
    const batch = await db.rpc("claim_announcement_emails");
    if (batch.error) throw batch.error;
    const outcomes = await Promise.allSettled(deliveries.parse(batch.data ?? []).map(async message => {
      const { state, problem } = await deliver(message, send);
      const { data, error } = await db.rpc("finish_announcement_email", {
        delivery_id: message.id, delivery_lease: message.lease, outcome: state, detail: problem,
      });
      if (error || !data) throw error ?? new Error("Announcement email lease expired");
      return state;
    }));
    if (outcomes.some(outcome => outcome.status === "rejected")) throw new Error("Could not record announcement delivery");
    return Response.json({ published: published.data, processed: outcomes.length }, { headers });
  } catch (failure) {
    if (failure instanceof HttpError) return Response.json({ error: failure.message }, { status: failure.status, headers });
    console.error("Announcement email worker failed");
    return Response.json({ error: "Announcement email job failed." }, { status: 500, headers });
  }
}
