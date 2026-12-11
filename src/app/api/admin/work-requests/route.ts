import { z } from "zod";
import { ok, fail } from "@/lib/http";
import { listWorkRequestsForTeam } from "@/lib/services/work-requests";
import { webActor } from "@/lib/services/web-actor";

export const dynamic = "force-dynamic";

const status = z.enum(["PENDING", "ADDED", "DECLINED"]).catch("PENDING");

/** Work requests for the team, oldest open request first. */
export async function GET(req: Request) {
  try {
    const s = status.parse(new URL(req.url).searchParams.get("status"));
    return ok({ requests: await listWorkRequestsForTeam(s, await webActor()) });
  } catch (e) {
    return fail(e);
  }
}
