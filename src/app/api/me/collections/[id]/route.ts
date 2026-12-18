import { ok, fail, readJson, rateLimit } from "@/lib/http";
import { deleteShelf, pinShelf, renameShelf } from "@/lib/services/library";
import { webActor } from "@/lib/services/web-actor";

export const dynamic = "force-dynamic";

/** Renames one of the person's shelves, or stars it with `{ "pinned": true }`. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    rateLimit(req, "library:write", 60);
    const id = (await params).id, body = await readJson(req), actor = await webActor();
    if (body && typeof body === "object" && "pinned" in body) return ok(await pinShelf(id, (body as { pinned: unknown }).pinned === true, actor));
    return ok(await renameShelf(id, body, actor));
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    rateLimit(req, "library:write", 60);
    return ok(await deleteShelf((await params).id, await webActor()));
  } catch (e) {
    return fail(e);
  }
}
