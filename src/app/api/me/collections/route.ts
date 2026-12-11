import { ok, fail, readJson, rateLimit } from "@/lib/http";
import { createShelf, listShelves } from "@/lib/services/library";
import { webActor } from "@/lib/services/web-actor";
import { LectaError } from "@/lib/services/errors";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    rateLimit(req, "library:read", 60);
    const params = new URL(req.url).searchParams;
    const rawType = params.get("targetType");
    const targetId = params.get("targetId") ?? undefined;
    if (rawType && rawType !== "WORK" && rawType !== "CURATION") throw new LectaError("VALIDATION_ERROR", "Invalid target type");
    if ((rawType && !targetId) || (!rawType && targetId)) throw new LectaError("VALIDATION_ERROR", "Target type and id must be provided together");
    return ok(await listShelves(await webActor(), rawType as "WORK" | "CURATION" | undefined, targetId));
  } catch (e) { return fail(e); }
}

export async function POST(req: Request) {
  try {
    rateLimit(req, "library:write", 60);
    return ok(await createShelf(await readJson(req), await webActor()), 201);
  } catch (e) { return fail(e); }
}
