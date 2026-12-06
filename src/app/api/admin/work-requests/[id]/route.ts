import { ok, fail, readJson, rateLimit } from "@/lib/http";
import { resolveWorkRequest } from "@/lib/services/work-requests";
import { webActor } from "@/lib/services/web-actor";

export const dynamic = "force-dynamic";

/** Answers a request: link a catalog work, add one by hand, or decline. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    rateLimit(req, "work-requests:resolve", 60);
    return ok(await resolveWorkRequest((await params).id, await readJson(req), await webActor()));
  } catch (e) {
    return fail(e);
  }
}
