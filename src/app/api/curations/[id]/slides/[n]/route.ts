import { fail, rateLimit } from "@/lib/http";
import { getExhibition } from "@/lib/services/exhibitions";
import { webActor } from "@/lib/services/web-actor";
import { LectaError } from "@/lib/services/errors";
import { siteUrl } from "@/lib/deployment";
import { curationSlide } from "@/lib/curation/slides";
import { parseSlideOptions } from "@/lib/curation/slide-plan";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; n: string }> };

/**
 * One picture of "이미지로 공유": GET /api/curations/:id/slides/:n?ratio=4x5&compose=works&layout=plate&theme=light&link=1
 * Read as the person asking, so the author can save pictures of a private draft too (without the closing link).
 */
export async function GET(req: Request, { params }: Context) {
  try {
    rateLimit(req, "curation:slides", 120);
    const { id, n } = await params;
    const index = Number(n);
    if (!Number.isInteger(index) || index < 0 || index > 40) throw new LectaError("VALIDATION_ERROR", "Unknown slide.");
    const ex = await getExhibition(id, await webActor());
    const shared = ex.visibility === "PUBLIC" || ex.visibility === "UNLISTED";
    const image = await curationSlide(ex, parseSlideOptions(new URL(req.url).searchParams), index, `${siteUrl()}/exhibitions/${ex.id}`, shared);
    if (!image) throw new LectaError("VALIDATION_ERROR", "Unknown slide.");
    image.headers.set("cache-control", shared ? "public, max-age=300" : "private, no-store");
    return image;
  } catch (e) { return fail(e); }
}
