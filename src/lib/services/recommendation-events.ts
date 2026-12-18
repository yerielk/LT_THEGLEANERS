import { asc, eq } from "drizzle-orm";
import { getDb, newId, type Db } from "../db";
import { exhibitionItems, recommendationEvents } from "../schema";
import type { Actor } from "./actor";

/**
 * Records that someone opened a recommended work from the panel. seedWorkIds are the exhibition's current works
 * (empty if it cannot be read). A failed write only logs: it must never break the page that caused it.
 */
export async function recordRecommendationClick(actor: Actor, e: { exhibitionId: string; workId: string; modelVersion: string }, db: Db = getDb()): Promise<void> {
  try {
    const seeds = await db.select({ workId: exhibitionItems.workId }).from(exhibitionItems)
      .where(eq(exhibitionItems.exhibitionId, e.exhibitionId)).orderBy(asc(exhibitionItems.position));
    await db.insert(recommendationEvents).values({
      id: newId("rev"), userId: actor.userId, exhibitionId: e.exhibitionId, seedWorkIds: seeds.map((s) => s.workId), candidateWorkId: e.workId,
      score: 0, scoreBreakdown: {}, modelVersion: e.modelVersion, action: "CLICKED",
    });
  } catch (err) {
    console.warn(`[rec-events] CLICKED not recorded: ${err instanceof Error ? err.message : err}`);
  }
}
