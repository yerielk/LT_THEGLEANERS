import { and, asc, count, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, newId, type Db } from "../db";
import { collectionItems, collections, exhibitions, likes, works } from "../schema";
import { LectaError } from "./errors";
import type { Actor } from "./actor";
import { zodMessage } from "../validators";
import { getWorksByIds, type WorkView } from "./works";
import { getExhibition, type ExhibitionView } from "./exhibitions";
import { recordUserEvent } from "./user-events";

/**
 * Likes and saved shelves. A like says "this is my taste" and feeds recommendations and popularity;
 * a save keeps something to come back to. Saves go to the person's default shelf, which can be renamed.
 */
export const DEFAULT_SHELF_NAME = "보관함";
export type TargetType = "WORK" | "CURATION";
const saveActionSchema = z.enum(["toggle", "save", "move", "remove"]);

const targetSchema = z.object({
  targetType: z.enum(["WORK", "CURATION"]),
  targetId: z.string().trim().min(3).max(80).regex(/^[A-Za-z0-9_\-]+$/, "invalid id"),
});
const nameSchema = z.object({ name: z.string().trim().min(1, "이름을 적어 주세요").max(40, "이름은 40자까지예요") });

function requireUser(actor: Actor): string {
  if (!actor.userId) throw new LectaError("UNAUTHORIZED", "Sign in to like or save.");
  return actor.userId;
}

async function parseTarget(input: unknown, actor: Actor, db: Db) {
  const parsed = targetSchema.safeParse(input);
  if (!parsed.success) throw new LectaError("VALIDATION_ERROR", zodMessage(parsed.error));
  const { targetType, targetId } = parsed.data;
  if (targetType === "WORK") {
    const [row] = await db.select({ id: works.id }).from(works).where(eq(works.id, targetId));
    if (!row) throw new LectaError("WORK_NOT_FOUND", `No work with id "${targetId}"`);
  } else {
    await getExhibition(targetId, actor, db); // throws when missing or not readable by this person
  }
  return parsed.data;
}

async function defaultShelf(db: Db, userId: string) {
  const [existing] = await db.select().from(collections).where(and(eq(collections.userId, userId), eq(collections.isDefault, true)));
  if (existing) return existing;
  const [created] = await db.insert(collections).values({ id: newId("col"), userId, name: DEFAULT_SHELF_NAME, isDefault: true }).returning();
  return created;
}

export async function likeCount(targetType: TargetType, targetId: string, db: Db = getDb()): Promise<number> {
  const [row] = await db.select({ n: count() }).from(likes).where(and(eq(likes.targetType, targetType), eq(likes.targetId, targetId)));
  return row?.n ?? 0;
}

export async function toggleLike(input: unknown, actor: Actor, db: Db = getDb()): Promise<{ liked: boolean; likes: number }> {
  const userId = requireUser(actor);
  const { targetType, targetId } = await parseTarget(input, actor, db);
  const mine = and(eq(likes.userId, userId), eq(likes.targetType, targetType), eq(likes.targetId, targetId));
  const removed = await db.delete(likes).where(mine).returning({ id: likes.targetId });
  if (!removed.length) await db.insert(likes).values({ userId, targetType, targetId }).onConflictDoNothing();
  await recordUserEvent(actor, { type: removed.length ? "UNLIKED" : "LIKED", targetType, targetId }, db);
  return { liked: !removed.length, likes: await likeCount(targetType, targetId, db) };
}

export async function toggleSave(input: unknown, actor: Actor, db: Db = getDb()) {
  const userId = requireUser(actor);
  const parsed = z.object({ ...targetSchema.shape, action: saveActionSchema.optional(), collectionId: z.string().trim().min(3).max(80).optional() }).safeParse(input);
  if (!parsed.success) throw new LectaError("VALIDATION_ERROR", zodMessage(parsed.error));
  const { targetType, targetId } = await parseTarget(parsed.data, actor, db);
  const action = parsed.data.action ?? "toggle";
  const ownShelves = await db.select({ id: collections.id }).from(collections).where(eq(collections.userId, userId));
  const ownIds = ownShelves.map((shelf) => shelf.id);
  const existing = ownIds.length ? await db.select({ collectionId: collectionItems.collectionId }).from(collectionItems)
    .where(and(inArray(collectionItems.collectionId, ownIds), eq(collectionItems.targetType, targetType), eq(collectionItems.targetId, targetId))) : [];
  if (action === "remove" || (action === "toggle" && existing.length > 0)) {
    if (ownIds.length) await db.delete(collectionItems).where(and(inArray(collectionItems.collectionId, ownIds), eq(collectionItems.targetType, targetType), eq(collectionItems.targetId, targetId)));
    if (existing.length) await recordUserEvent(actor, { type: "UNSAVED", targetType, targetId }, db);
    const fallback = await defaultShelf(db, userId);
    return { saved: false, shelf: { id: fallback.id, name: fallback.name }, collectionIds: [] as string[] };
  }
  let shelf = parsed.data.collectionId
    ? (await db.select().from(collections).where(and(eq(collections.id, parsed.data.collectionId), eq(collections.userId, userId))))[0]
    : await defaultShelf(db, userId);
  if (!shelf && action === "save" && ownShelves.length === 0) shelf = await defaultShelf(db, userId);
  if (!shelf) throw new LectaError("VALIDATION_ERROR", "No such folder");
  if (action === "move" && ownIds.length) {
    await db.delete(collectionItems).where(and(inArray(collectionItems.collectionId, ownIds), eq(collectionItems.targetType, targetType), eq(collectionItems.targetId, targetId)));
  }
  const inserted = await db.insert(collectionItems).values({ collectionId: shelf.id, targetType, targetId }).onConflictDoNothing().returning({ id: collectionItems.targetId });
  if (inserted.length) await recordUserEvent(actor, { type: "SAVED", targetType, targetId, props: action === "move" ? { shelf_id: shelf.id, action: "move" } : { shelf_id: shelf.id } }, db);
  const collectionIds = action === "move" ? [shelf.id] : [...new Set([...existing.map((item) => item.collectionId), shelf.id])];
  return { saved: true, shelf: { id: shelf.id, name: shelf.name }, collectionIds };
}

/**
 * Likes without toggling: a like that is already there stays. Two calls at once cannot cancel each other out,
 * which a check-then-toggle could (an agent retrying after a timeout). added=false when it was already liked.
 */
export async function ensureLike(input: unknown, actor: Actor, db: Db = getDb()): Promise<{ added: boolean }> {
  const userId = requireUser(actor);
  const { targetType, targetId } = await parseTarget(input, actor, db);
  const rows = await db.insert(likes).values({ userId, targetType, targetId }).onConflictDoNothing().returning({ id: likes.targetId });
  if (rows.length) await recordUserEvent(actor, { type: "LIKED", targetType, targetId }, db);
  return { added: rows.length > 0 };
}

/**
 * Saves without toggling, like ensureLike. Something already in any of the person's folders stays where it is
 * (added=false); otherwise it goes to the default folder.
 */
export async function ensureSave(input: unknown, actor: Actor, db: Db = getDb()): Promise<{ added: boolean; shelf: { id: string; name: string } }> {
  const userId = requireUser(actor);
  const { targetType, targetId } = await parseTarget(input, actor, db);
  const [already] = await db.select({ id: collections.id, name: collections.name }).from(collectionItems)
    .innerJoin(collections, eq(collections.id, collectionItems.collectionId))
    .where(and(eq(collections.userId, userId), eq(collectionItems.targetType, targetType), eq(collectionItems.targetId, targetId))).limit(1);
  if (already) return { added: false, shelf: already };
  const shelf = await defaultShelf(db, userId);
  const rows = await db.insert(collectionItems).values({ collectionId: shelf.id, targetType, targetId }).onConflictDoNothing().returning({ id: collectionItems.targetId });
  if (rows.length) await recordUserEvent(actor, { type: "SAVED", targetType, targetId, props: { shelf_id: shelf.id } }, db);
  return { added: rows.length > 0, shelf: { id: shelf.id, name: shelf.name } };
}

export async function createShelf(input: unknown, actor: Actor, db: Db = getDb()) {
  const userId = requireUser(actor);
  const parsed = nameSchema.safeParse(input);
  if (!parsed.success) throw new LectaError("VALIDATION_ERROR", zodMessage(parsed.error));
  const existing = await db.select({ name: collections.name }).from(collections).where(eq(collections.userId, userId));
  const usedNames = new Set(existing.map((shelf) => shelf.name.toLocaleLowerCase()));
  let name = parsed.data.name;
  if (usedNames.has(name.toLocaleLowerCase())) {
    let suffix = 1;
    while (true) {
      const marker = `(${suffix})`;
      const base = parsed.data.name.slice(0, 40 - marker.length).trimEnd();
      name = `${base}${marker}`;
      if (!usedNames.has(name.toLocaleLowerCase())) break;
      suffix += 1;
    }
  }
  const [created] = await db.insert(collections).values({ id: newId("col"), userId, name, isDefault: false }).returning();
  return { id: created.id, name: created.name, isDefault: created.isDefault };
}

export async function deleteShelf(id: string, actor: Actor, db: Db = getDb()) {
  const userId = requireUser(actor);
  const [folder] = await db.select().from(collections).where(and(eq(collections.id, id), eq(collections.userId, userId)));
  if (!folder) throw new LectaError("VALIDATION_ERROR", "No such folder");
  if (folder.isDefault) throw new LectaError("VALIDATION_ERROR", "The default folder cannot be deleted.");
  const fallback = await defaultShelf(db, userId);
  const items = await db.select().from(collectionItems).where(eq(collectionItems.collectionId, folder.id));
  for (const item of items) await db.insert(collectionItems).values({ collectionId: fallback.id, targetType: item.targetType, targetId: item.targetId }).onConflictDoNothing();
  await db.delete(collections).where(and(eq(collections.id, folder.id), eq(collections.userId, userId)));
  return { id: folder.id, movedTo: fallback.id, movedCount: items.length };
}

export async function listShelves(actor: Actor, targetType?: TargetType, targetId?: string, db: Db = getDb()) {
  const userId = requireUser(actor);
  const fallback = await defaultShelf(db, userId);
  const shelves = await db.select({ id: collections.id, name: collections.name, isDefault: collections.isDefault })
    .from(collections).where(eq(collections.userId, userId)).orderBy(desc(collections.isDefault), collections.createdAt);
  const savedCollectionIds = targetType && targetId
    ? (await db.select({ id: collectionItems.collectionId }).from(collectionItems).innerJoin(collections, eq(collections.id, collectionItems.collectionId))
      .where(and(eq(collections.userId, userId), eq(collectionItems.targetType, targetType), eq(collectionItems.targetId, targetId)))).map((row) => row.id)
    : [];
  return { shelves: shelves.length ? shelves : [{ id: fallback.id, name: fallback.name, isDefault: true }], savedCollectionIds };
}
export async function renameShelf(id: string, input: unknown, actor: Actor, db: Db = getDb()): Promise<{ id: string; name: string }> {
  const userId = requireUser(actor);
  const parsed = nameSchema.safeParse(input);
  if (!parsed.success) throw new LectaError("VALIDATION_ERROR", zodMessage(parsed.error));
  const existing = await db.select({ id: collections.id, name: collections.name }).from(collections).where(eq(collections.userId, userId));
  if (existing.some((shelf) => shelf.id !== id && shelf.name.toLocaleLowerCase() === parsed.data.name.toLocaleLowerCase())) throw new LectaError("VALIDATION_ERROR", "A folder with that name already exists.");
  const [row] = await db.update(collections).set({ name: parsed.data.name }).where(and(eq(collections.id, id), eq(collections.userId, userId))).returning();
  if (!row) throw new LectaError("VALIDATION_ERROR", "No such shelf");
  return { id: row.id, name: row.name };
}

export const MAX_STARRED_SHELVES = 3;

/**
 * Stars or unstars a folder. Starred folders stay in the My rooms tab row; a fourth star replaces the oldest one.
 * Returns every starred folder id afterwards, oldest first.
 */
export async function pinShelf(id: string, pinned: boolean, actor: Actor, db: Db = getDb()): Promise<{ id: string; pinned: boolean; starred: string[]; unstarred: string | null }> {
  const userId = requireUser(actor);
  const [folder] = await db.select().from(collections).where(and(eq(collections.id, id), eq(collections.userId, userId)));
  if (!folder) throw new LectaError("VALIDATION_ERROR", "No such folder");
  let unstarred: string | null = null;
  if (pinned && !folder.pinnedAt) {
    const starred = await db.select({ id: collections.id }).from(collections)
      .where(and(eq(collections.userId, userId), isNotNull(collections.pinnedAt))).orderBy(asc(collections.pinnedAt));
    if (starred.length >= MAX_STARRED_SHELVES) {
      unstarred = starred[0].id;
      await db.update(collections).set({ pinnedAt: null }).where(and(eq(collections.id, unstarred), eq(collections.userId, userId)));
    }
    await db.update(collections).set({ pinnedAt: new Date() }).where(and(eq(collections.id, id), eq(collections.userId, userId)));
  } else if (!pinned && folder.pinnedAt) {
    await db.update(collections).set({ pinnedAt: null }).where(and(eq(collections.id, id), eq(collections.userId, userId)));
  }
  const after = await db.select({ id: collections.id }).from(collections)
    .where(and(eq(collections.userId, userId), isNotNull(collections.pinnedAt))).orderBy(asc(collections.pinnedAt));
  return { id, pinned, starred: after.map((row) => row.id), unstarred };
}

/** What the buttons need for one thing: is it liked, is it saved, and how many people like it. */
export async function reactionState(targetType: TargetType, targetId: string, actor: Actor, db: Db = getDb()) {
  const total = await likeCount(targetType, targetId, db);
  if (!actor.userId) return { liked: false, saved: false, likes: total, canReact: false };
  const [[liked], saved] = await Promise.all([
    db.select({ id: likes.targetId }).from(likes).where(and(eq(likes.userId, actor.userId), eq(likes.targetType, targetType), eq(likes.targetId, targetId))),
    db.select({ id: collectionItems.targetId }).from(collectionItems).innerJoin(collections, eq(collections.id, collectionItems.collectionId))
      .where(and(eq(collections.userId, actor.userId), eq(collectionItems.targetType, targetType), eq(collectionItems.targetId, targetId))),
  ]);
  return { liked: !!liked, saved: saved.length > 0, likes: total, canReact: true };
}

/** Works a person liked, newest first. Used as taste seeds next to the onboarding picks. */
export async function likedWorkIds(userId: string, db: Db = getDb(), limit = 32): Promise<string[]> {
  const rows = await db.select({ id: likes.targetId }).from(likes).where(and(eq(likes.userId, userId), eq(likes.targetType, "WORK"))).orderBy(desc(likes.createdAt)).limit(limit);
  return rows.map((r) => r.id);
}

/** Like counts for many curations at once, for ranking. */
export async function curationLikeCounts(ids: string[], db: Db = getDb()): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const rows = await db.select({ id: likes.targetId, n: count() }).from(likes).where(and(eq(likes.targetType, "CURATION"), inArray(likes.targetId, ids))).groupBy(likes.targetId);
  return new Map(rows.map((r) => [r.id, r.n]));
}

export interface LibraryView {
  shelves: { id: string; name: string; isDefault: boolean; pinnedAt: string | null; lastAddedAt: string; works: WorkView[]; curations: ExhibitionView[] }[];
  liked: { works: WorkView[]; curations: ExhibitionView[] };
}

async function resolve(rows: { targetType: TargetType; targetId: string }[], actor: Actor, db: Db) {
  const workList = await getWorksByIds(rows.filter((r) => r.targetType === "WORK").map((r) => r.targetId), db);
  const byId = new Map(workList.map((w) => [w.id, w]));
  const curationIds = rows.filter((r) => r.targetType === "CURATION").map((r) => r.targetId);
  const existing = curationIds.length ? await db.select({ id: exhibitions.id }).from(exhibitions).where(inArray(exhibitions.id, curationIds)) : [];
  const alive = new Set(existing.map((r) => r.id));
  const curations: ExhibitionView[] = [];
  for (const id of curationIds) {
    if (!alive.has(id)) continue;
    // a saved curation that has since gone private is simply left out
    try { curations.push(await getExhibition(id, actor, db)); } catch { /* not readable any more */ }
  }
  return { works: rows.filter((r) => r.targetType === "WORK").map((r) => byId.get(r.targetId)).filter((w): w is WorkView => !!w), curations };
}

export async function getLibrary(actor: Actor, db: Db = getDb()): Promise<LibraryView> {
  if (!actor.userId) return { shelves: [], liked: { works: [], curations: [] } };
  await defaultShelf(db, actor.userId);
  const shelfRows = await db.select().from(collections).where(eq(collections.userId, actor.userId)).orderBy(desc(collections.isDefault), collections.createdAt);
  const shelves = [];
  for (const shelf of shelfRows) {
    const items = await db.select().from(collectionItems).where(eq(collectionItems.collectionId, shelf.id)).orderBy(desc(collectionItems.createdAt));
    const lastAddedAt = (items[0]?.createdAt ?? shelf.createdAt).toISOString();
    shelves.push({ id: shelf.id, name: shelf.name, isDefault: shelf.isDefault, pinnedAt: shelf.pinnedAt?.toISOString() ?? null, lastAddedAt, ...(await resolve(items, actor, db)) });
  }
  const likedRows = await db.select().from(likes).where(eq(likes.userId, actor.userId)).orderBy(desc(likes.createdAt)).limit(60);
  return { shelves, liked: await resolve(likedRows, actor, db) };
}
