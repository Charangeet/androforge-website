import { z } from "zod";
import { HttpError, readJson, staff, uuid, type Database } from "./backend";
import { finalResultMessages, type PublicFinalWinners } from "./final-results";
import { currentTeam } from "./round-backend";

const endpoint = "round/admin/final-results";
const approval = z.object({
  fingerprint: z.string().regex(/^[a-f0-9]{32}$/),
  ranked: z.array(uuid).min(1).max(100),
  overallCount: z.number().int().min(1).max(3),
  trackAwards: z.boolean(),
  tieReason: z.string().trim().max(1000),
});

function privateJson(data: unknown) {
  return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
}

export async function publicFinalWinners(db: Database): Promise<PublicFinalWinners> {
  const { data, error } = await db.rpc("published_final_winners");
  if (error) throw error;
  return data;
}

export async function handleFinalResults(db: Database, request: Request, action: string) {
  if (action === "round/final-results" && request.method === "GET") {
    const team = await currentTeam(db, request);
    const { data, error } = await db.rpc("published_final_result", { p_team: team.id });
    if (error) throw error;
    return privateJson({ publication: data });
  }
  if (action === endpoint && request.method === "GET") {
    await staff(db, request, ["admin"]);
    const { data, error } = await db.rpc("final_results_review");
    if (error) throw error;
    return privateJson(data);
  }
  if (action === endpoint + "/extend-judging" && request.method === "POST") {
    const { id } = await staff(db, request, ["admin"]);
    const input = z.object({ closes: z.iso.datetime({ offset: true }), reason: z.string().trim().min(1).max(500) })
      .parse(await readJson(request));
    const { data, error } = await db.rpc("extend_final_judging", { p_admin: id, p_closes: input.closes, p_reason: input.reason });
    if (error) throw error;
    if (data !== "extended") throw new HttpError(data === "admin_required" ? 403 : 409,
      finalResultMessages[data] ?? "Could not extend final judging.");
    return privateJson({ result: data });
  }
  if ((action === endpoint + "/approve" || action === endpoint + "/publish") && request.method === "POST") {
    const { id } = await staff(db, request, ["admin"]);
    const publishing = action.endsWith("/publish");
    const body = await readJson(request);
    const input = publishing ? null : approval.parse(body);
    const revision = publishing ? z.object({ revision: uuid }).parse(body).revision : null;
    const { data, error } = await db.rpc("save_final_results", {
      p_admin: id,
      p_fingerprint: input?.fingerprint ?? null,
      p_ranked: input?.ranked ?? null,
      p_overall_count: input?.overallCount ?? null,
      p_track_awards: input?.trackAwards ?? null,
      p_tie_reason: input?.tieReason ?? null,
      p_publish_revision: revision,
    });
    if (error) throw error;
    if (data !== (publishing ? "published" : "approved")) {
      throw new HttpError(data === "admin_required" ? 403 : 409, finalResultMessages[data] ?? "Could not save final results.");
    }
    return privateJson({ result: data });
  }
  return null;
}
