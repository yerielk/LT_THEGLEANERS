import { and, count, eq, inArray } from "drizzle-orm";
import { ok, fail, rateLimit } from "@/lib/http";
import { getDb } from "@/lib/db";
import { collectionItems, collections, likes } from "@/lib/schema";
import { webActor } from "@/lib/services/web-actor";

export const dynamic = "force-dynamic";

/** Batch-load public like totals and the current viewer's reaction state for work cards. */
export async function GET(req: Request) {
  try {
    rateLimit(req, "works", 60);
    const ids = [...new Set(new URL(req.url).searchParams.getAll("id").filter((id) => /^[A-Za-z0-9_-]{3,80}$/.test(id)))].slice(0, 60);
    if (!ids.length) return ok({ reactions: {} });
    const actor = await webActor();
    const db = getDb();
    const totals = await db.select({ id: likes.targetId, likes: count() }).from(likes)
      .where(and(eq(likes.targetType, "WORK"), inArray(likes.targetId, ids))).groupBy(likes.targetId);
    const [likedRows, savedRows] = actor.userId ? await Promise.all([
      db.select({ id: likes.targetId }).from(likes).where(and(eq(likes.userId, actor.userId), eq(likes.targetType, "WORK"), inArray(likes.targetId, ids))),
      db.select({ id: collectionItems.targetId }).from(collectionItems).innerJoin(collections, eq(collections.id, collectionItems.collectionId))
        .where(and(eq(collections.userId, actor.userId), eq(collectionItems.targetType, "WORK"), inArray(collectionItems.targetId, ids))),
    ]) : [[], []];
    const countById = new Map(totals.map((row) => [row.id, row.likes]));
    const liked = new Set(likedRows.map((row) => row.id));
    const saved = new Set(savedRows.map((row) => row.id));
    return ok({ reactions: Object.fromEntries(ids.map((id) => [id, { liked: liked.has(id), saved: saved.has(id), likes: countById.get(id) ?? 0, canReact: !!actor.userId }])) });
  } catch (e) { return fail(e); }
}
