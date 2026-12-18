import { ok, fail } from "@/lib/http";
import { getWork } from "@/lib/services/works";
import { getLineage } from "@/lib/services/lineage";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await getWork(id);
    return ok({ workId: id, lineage: await getLineage([id]) });
  } catch (e) {
    return fail(e);
  }
}
