import { ok, fail, readJson, rateLimit } from "@/lib/http";
import { getProfile, isHandleAvailable, updateProfile } from "@/lib/services/profile";
import { webActor } from "@/lib/services/web-actor";

export const dynamic = "force-dynamic";

/** The signed-in editor's profile. `?handle=` asks whether an editor ID is free. */
export async function GET(req: Request) {
  try {
    const actor = await webActor();
    const handle = new URL(req.url).searchParams.get("handle");
    if (handle !== null) return ok({ available: await isHandleAvailable(handle, actor) });
    return ok(await getProfile(actor));
  } catch (e) {
    return fail(e);
  }
}

export async function PATCH(req: Request) {
  try {
    rateLimit(req, "profile:write", 30);
    return ok(await updateProfile(await readJson(req), await webActor()));
  } catch (e) {
    return fail(e);
  }
}
