import { ok, fail, readJson, rateLimit } from "@/lib/http";
import { toggleSave } from "@/lib/services/library";
import { webActor } from "@/lib/services/web-actor";
import { revalidatePath } from "next/cache";

export const dynamic = "force-dynamic";

/** Saves a work or a curation to the default shelf, or takes it off. */
export async function POST(req: Request) {
  try {
    rateLimit(req, "library:write", 60);
    const result = await toggleSave(await readJson(req), await webActor());
    revalidatePath("/me");
    return ok(result);
  } catch (e) {
    return fail(e);
  }
}
