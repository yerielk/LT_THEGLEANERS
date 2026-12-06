import { ok, fail, readJson, rateLimit } from "@/lib/http";
import { createWorkRequest, listMyWorkRequests, markWorkRequestsSeen } from "@/lib/services/work-requests";
import { webActor } from "@/lib/services/web-actor";

export const dynamic = "force-dynamic";

/** The person's work requests and how many answers they have not seen. */
export async function GET() {
  try {
    return ok(await listMyWorkRequests(await webActor()));
  } catch (e) {
    return fail(e);
  }
}

/** Asks the team to add a work the catalog does not have. */
export async function POST(req: Request) {
  try {
    rateLimit(req, "work-requests:write", 10);
    const out = await createWorkRequest(await readJson(req), await webActor());
    return ok(out, out.created ? 201 : 200);
  } catch (e) {
    return fail(e);
  }
}

/** Marks every answered request as seen (the notification has been read). */
export async function PATCH(req: Request) {
  try {
    rateLimit(req, "work-requests:seen", 30);
    return ok(await markWorkRequestsSeen(await webActor()));
  } catch (e) {
    return fail(e);
  }
}
