import { ok, fail, rateLimit, readBytes } from "@/lib/http";
import { clearAvatar, setAvatar } from "@/lib/services/profile";
import { webActor } from "@/lib/services/web-actor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Replaces the profile photo with the cropped image in the request body. */
export async function PUT(req: Request) {
  try {
    rateLimit(req, "profile:avatar", 20);
    return ok(await setAvatar(await readBytes(req, 5 * 1024 * 1024), await webActor()));
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request) {
  try {
    rateLimit(req, "profile:avatar", 20);
    return ok(await clearAvatar(await webActor()));
  } catch (e) {
    return fail(e);
  }
}
