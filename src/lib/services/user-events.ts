import { getDb, type Db } from "../db";
import { userEvents } from "../schema";
import type { Actor } from "./actor";

export type UserEventType = "LIKED" | "UNLIKED" | "SAVED" | "UNSAVED" | "WORK_VIEWED";

export type UserEvent = {
  type: UserEventType;
  targetType: "WORK" | "CURATION";
  targetId: string;
  /** Where or how it happened, e.g. { via: "recommendation" }. */
  props?: Record<string, string>;
};

/**
 * Records what a signed-in person (or the local demo user, or an agent acting for one) did. Anonymous visits are
 * not tracked. A failed write only logs: a log line must never break the request that caused it.
 */
export async function recordUserEvent(actor: Actor, e: UserEvent, db: Db = getDb()): Promise<void> {
  if (!actor.userId) return;
  try {
    await db.insert(userEvents).values({
      userId: actor.userId,
      eventType: e.type,
      targetType: e.targetType,
      targetId: e.targetId,
      actorKind: actor.kind,
      props: e.props ?? {},
    });
  } catch (err) {
    console.warn(`[user-events] ${e.type} not recorded: ${err instanceof Error ? err.message : err}`);
  }
}
