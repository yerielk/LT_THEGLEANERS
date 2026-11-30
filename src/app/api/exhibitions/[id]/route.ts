import { ok, fail, readJson, rateLimit } from "@/lib/http";
import { deleteExhibition, getExhibition, updateExhibition } from "@/lib/services/exhibitions";
import { webActor } from "@/lib/services/web-actor";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  try {
    return ok({ exhibition: await getExhibition((await params).id, await webActor()) });
  } catch (e) {
    return fail(e);
  }
}

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    rateLimit(req, "exhibitions:write", 20);
    return ok({ exhibition: await updateExhibition((await params).id, await readJson(req), await webActor()) });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    rateLimit(req, "exhibitions:write", 20);
    return ok(await deleteExhibition((await params).id, await webActor()));
  } catch (e) {
    return fail(e);
  }
}
