import { getExhibition } from "@/lib/services/exhibitions";
import { ANONYMOUS } from "@/lib/services/actor";
import { curationOgImage, fallbackOgImage, OG_SIZE } from "@/lib/curation/og";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const alt = "Lecta curation cover";
export const size = OG_SIZE;
export const contentType = "image/png";

/** The cover a shared link shows. Read as a stranger would: a private draft gets the plain card. */
export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    return await curationOgImage(await getExhibition(id, ANONYMOUS));
  } catch {
    return fallbackOgImage();
  }
}
