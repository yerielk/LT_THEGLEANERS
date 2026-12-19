import { ok, fail, readJson, rateLimit } from "@/lib/http";
import { createFeedback } from "@/lib/services/feedback";
import { webActor } from "@/lib/services/web-actor";

export const dynamic = "force-dynamic";

/** Sends a note about the app (a bug, an idea) to the team. */
export async function POST(req: Request) {
  try {
    rateLimit(req, "feedback:write", 5);
    return ok({ feedback: await createFeedback(await readJson(req), await webActor()) }, 201);
  } catch (e) {
    return fail(e);
  }
}
