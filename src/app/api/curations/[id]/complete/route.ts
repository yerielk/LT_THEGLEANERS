import { fail, ok, rateLimit } from "@/lib/http";
import { completeCurationEdit } from "@/lib/services/curation-editor";
import { webActor } from "@/lib/services/web-actor";

type Context = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Context) {
  try {
    rateLimit(req, "curation:complete", 30);
    const ex = await completeCurationEdit((await params).id, await webActor());
    return ok({ id: ex.id, isInProgress: ex.isInProgress });
  } catch (error) { return fail(error); }
}
