import { fail } from "@/lib/http";
import { readAvatar } from "@/lib/services/profile";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { bytes, mime } = await readAvatar((await params).id);
    // the URL carries ?v=<updated time>, so a new photo gets a new URL
    return new Response(new Uint8Array(bytes), { headers: { "content-type": mime, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
  } catch (e) {
    return fail(e);
  }
}
