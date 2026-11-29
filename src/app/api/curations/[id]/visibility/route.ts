import { fail, ok, rateLimit, readJson } from "@/lib/http";
import { setCurationVisibility } from "@/lib/services/curation-editor";
import { webActor } from "@/lib/services/web-actor";

type Context = { params: Promise<{ id: string }> };
/** Body: { visibility: "PUBLIC" | "UNLISTED" | "DRAFT" } */
export async function POST(req: Request, { params }: Context) {
  try {
    rateLimit(req, "curation:visibility", 30);
    const ex = await setCurationVisibility((await params).id, await readJson(req, 1024), await webActor());
    return ok({ id: ex.id, visibility: ex.visibility });
  } catch (e) { return fail(e); }
}
