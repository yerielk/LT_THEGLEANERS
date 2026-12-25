import { and, asc, count, desc, eq, inArray, max, ne, or, sql } from "drizzle-orm";
import { getDb, newId, type Db } from "../db";
import { collectionItems, exhibitionItems, exhibitions, likes, recommendationEvents, tasteSignals, user } from "../schema";
import { LectaError } from "./errors";
import type { Actor } from "./actor";
import { featuredCache, invalidateFeaturedCache } from "./catalog-cache";
import { getWorksByIds, type WorkView } from "./works";
import { createExhibitionSchema, patchExhibitionSchema, addItemSchema, zodMessage, type CreateExhibitionInput } from "../validators";
import { extractTagsFromText, normalize } from "../recommendation/tags";
import { queryTagWeights } from "../recommendation/search-tags";
import type { CurationDocument } from "../curation/document";

/** PUBLIC is listed everywhere; UNLISTED opens for anyone with the link but is never listed; DRAFT and PRIVATE are the owner's only. */
export type Visibility = "DRAFT" | "PRIVATE" | "PUBLIC" | "UNLISTED";

export interface ExhibitionItemView {
  workId: string;
  position: number;
  curatorNote: string | null;
  work: WorkView;
}

export interface ExhibitionView {
  id: string;
  number: number;
  title: string;
  description: string | null;
  visibility: Visibility;
  layoutTemplate: string;
  curationData: CurationDocument | null;
  isInProgress: boolean;
  isEditorial: boolean;
  ownerId: string;
  ownerName: string;
  isOwner: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  items: ExhibitionItemView[];
}

/** What is the same for every reader. Only this part may be cached; isOwner is added per request. */
export type SharedExhibition = Omit<ExhibitionView, "isOwner">;

type Row = typeof exhibitions.$inferSelect;

function canRead(row: Row, actor: Actor) {
  return row.visibility === "PUBLIC" || row.visibility === "UNLISTED" || (actor.userId !== null && row.ownerId === actor.userId);
}

async function load(db: Db, row: Row, actor: Actor): Promise<ExhibitionView> {
  const items = await db
    .select()
    .from(exhibitionItems)
    .where(eq(exhibitionItems.exhibitionId, row.id))
    .orderBy(asc(exhibitionItems.position), asc(exhibitionItems.id));
  const [workList, [owner]] = await Promise.all([
    getWorksByIds(items.map((i) => i.workId), db),
    db.select({ name: user.name }).from(user).where(eq(user.id, row.ownerId)),
  ]);
  // colours the editor preview sampled for this curation stand in for works without a stored palette
  const sampled = new Map((row.curationData?.items ?? []).filter((i) => i.palette?.length).map((i) => [i.id, i.palette!]));
  const works = new Map(workList.map((w) => [w.id, w.palette?.length || !sampled.has(w.id) ? w : { ...w, palette: sampled.get(w.id)! }]));
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    description: row.description,
    visibility: row.visibility,
    layoutTemplate: row.layoutTemplate,
    curationData: row.curationData,
    isInProgress: row.isInProgress,
    isEditorial: row.isEditorial,
    ownerId: row.ownerId,
    ownerName: owner?.name ?? "unknown",
    isOwner: actor.userId !== null && actor.userId === row.ownerId,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    items: items
      .filter((i) => works.has(i.workId))
      .map((i) => ({ workId: i.workId, position: i.position, curatorNote: i.curatorNote, work: works.get(i.workId)! })),
  };
}

async function rowOrThrow(db: Db, id: string): Promise<Row> {
  const [row] = await db.select().from(exhibitions).where(eq(exhibitions.id, id));
  if (!row) throw new LectaError("EXHIBITION_NOT_FOUND", `No exhibition with id "${id}"`);
  return row;
}

export async function getExhibition(id: string, actor: Actor, db: Db = getDb()): Promise<ExhibitionView> {
  const row = await rowOrThrow(db, id);
  // A private draft is reported as "not found" to non-owners would leak less, but the spec asks for an
  // explicit permission failure so agents can tell the two apart.
  if (!canRead(row, actor)) {
    throw new LectaError(actor.userId ? "FORBIDDEN" : "UNAUTHORIZED", "This exhibition is a private draft. Only its owner can read it.");
  }
  return load(db, row, actor);
}

/** Every public curation. The part all readers share is cached 60 s per process (see catalog-cache.ts). */
export async function listFeatured(actor: Actor, db: Db = getDb()): Promise<ExhibitionView[]> {
  const shared = await featuredCache.get(async () =>
    loadShared(db, await db.select().from(exhibitions).where(eq(exhibitions.visibility, "PUBLIC")).orderBy(asc(exhibitions.number))));
  return shared.map((ex) => forActor(ex, actor));
}

/** Bulk-loads only exhibitions the actor may read, avoiding one query group per candidate in Discover. */
export async function listVisibleForRecommendations(actor: Actor, db: Db = getDb()): Promise<ExhibitionView[]> {
  const rows = await db.select().from(exhibitions).where(actor.userId
    ? or(eq(exhibitions.visibility, "PUBLIC"), eq(exhibitions.ownerId, actor.userId))
    : eq(exhibitions.visibility, "PUBLIC")).orderBy(asc(exhibitions.id));
  return loadMany(db, rows.filter((row) => canRead(row, actor)), actor);
}

function forActor(ex: SharedExhibition, actor: Actor): ExhibitionView {
  return { ...ex, isOwner: actor.userId !== null && actor.userId === ex.ownerId };
}

async function loadMany(db: Db, rows: Row[], actor: Actor): Promise<ExhibitionView[]> {
  return (await loadShared(db, rows)).map((ex) => forActor(ex, actor));
}

async function loadShared(db: Db, rows: Row[]): Promise<SharedExhibition[]> {
  const visible = rows;
  if (!visible.length) return [];

  const ids = visible.map((row) => row.id);
  const itemRows = await db.select().from(exhibitionItems).where(inArray(exhibitionItems.exhibitionId, ids))
    .orderBy(asc(exhibitionItems.position), asc(exhibitionItems.id));
  const itemWorkIds = [...new Set(itemRows.map((item) => item.workId))];
  const workList = await getWorksByIds(itemWorkIds, db);
  const worksById = new Map(workList.map((work) => [work.id, work]));
  const ownerIds = [...new Set(visible.map((row) => row.ownerId))];
  const owners = await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ownerIds));
  const ownerNames = new Map(owners.map((owner) => [owner.id, owner.name]));
  const itemsByExhibition = new Map<string, typeof itemRows>();
  for (const item of itemRows) {
    const list = itemsByExhibition.get(item.exhibitionId) ?? [];
    list.push(item);
    itemsByExhibition.set(item.exhibitionId, list);
  }

  return visible.map((row) => ({
    id: row.id,
    number: row.number,
    title: row.title,
    description: row.description,
    visibility: row.visibility,
    layoutTemplate: row.layoutTemplate,
    curationData: row.curationData,
    isInProgress: row.isInProgress,
    isEditorial: row.isEditorial,
    ownerId: row.ownerId,
    ownerName: ownerNames.get(row.ownerId) ?? "unknown",
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    items: (itemsByExhibition.get(row.id) ?? []).filter((item) => worksById.has(item.workId)).map((item) => ({
      workId: item.workId,
      position: item.position,
      curatorNote: item.curatorNote,
      work: worksById.get(item.workId)!,
    })),
  }));
}

function curationTagSearchScore(exhibition: ExhibitionView, queryTags: Map<string, number>, queryWeightTotal: number): { fit: number; coverage: number } {
  if (!exhibition.items.length || !queryWeightTotal) return { fit: 0, coverage: 0 };
  const tagMax = new Map<string, number>();
  const tagWorkCounts = new Map<string, number>();
  for (const item of exhibition.items) {
    const workTags = new Map<string, number>();
    for (const tag of item.work.tags) workTags.set(tag.key, Math.max(workTags.get(tag.key) ?? 0, tag.weight));
    for (const [key, weight] of workTags) {
      tagMax.set(key, Math.max(tagMax.get(key) ?? 0, weight));
      tagWorkCounts.set(key, (tagWorkCounts.get(key) ?? 0) + 1);
    }
  }

  let fit = 0;
  let coverage = 0;
  for (const [key, queryWeight] of queryTags) {
    fit += queryWeight * (tagMax.get(key) ?? 0);
    coverage += queryWeight * ((tagWorkCounts.get(key) ?? 0) / exhibition.items.length);
  }
  return { fit: fit / queryWeightTotal, coverage: coverage / queryWeightTotal };
}

function personalCurationOverlap(workIds: Set<string>, personalWorkIds: Set<string>): number {
  if (!workIds.size || !personalWorkIds.size) return 0;
  let intersection = 0;
  for (const workId of workIds) if (personalWorkIds.has(workId)) intersection++;
  const union = workIds.size + personalWorkIds.size - intersection;
  return union ? intersection / union : 0;
}

/** Rank readable curations by tag similarity and literal editorial/work matches. */
export async function searchVisibleExhibitions(query: string, actor: Actor, db: Db = getDb()): Promise<ExhibitionView[]> {
  if (!normalize(query).trim()) return [];
  const normalizedQuery = normalize(query).trim();
  const queryTags = queryTagWeights(query, 0.62);
  const queryWeightTotal = [...queryTags.values()].reduce((sum, weight) => sum + weight, 0);
  const [exhibitions, personalCurations] = await Promise.all([
    listVisibleForRecommendations(actor, db),
    actor.userId ? listMine(actor, db) : Promise.resolve([]),
  ]);
  const personalWorkIds = new Set(personalCurations.flatMap((curation) => curation.items.map((item) => item.workId)));

  return exhibitions.map((exhibition) => {
    const workIds = new Set(exhibition.items.map((item) => item.workId));
    const { fit, coverage } = curationTagSearchScore(exhibition, queryTags, queryWeightTotal);
    const overlap = personalCurationOverlap(workIds, personalWorkIds);
    const matches = (text: string | null | undefined) => !!text && normalize(text).includes(normalizedQuery);
    const textFit = matches(exhibition.title) ? 1
      : exhibition.items.some((item) => [item.work.title, item.work.originalTitle, item.work.creator].some(matches)) ? 0.7
      : matches(exhibition.description) || exhibition.items.some((item) => matches(item.curatorNote)) ? 0.4 : 0;
    return { exhibition, relevant: fit > 0 || textFit > 0, score: 0.6 * fit + 0.3 * coverage + 0.1 * overlap + 0.25 * textFit };
  }).filter((candidate) => candidate.relevant).sort((a, b) => b.score - a.score || a.exhibition.number - b.exhibition.number || a.exhibition.id.localeCompare(b.exhibition.id))
    .map(({ exhibition }) => exhibition);
}

export async function listMine(actor: Actor, db: Db = getDb()): Promise<ExhibitionView[]> {
  if (!actor.userId) return [];
  const rows = await db.select().from(exhibitions).where(eq(exhibitions.ownerId, actor.userId)).orderBy(desc(exhibitions.createdAt), asc(exhibitions.id));
  return loadMany(db, rows, actor);
}

function requireWriter(actor: Actor): string {
  if (!actor.userId) throw new LectaError("UNAUTHORIZED", "Writing requires signing in (or DEMO_MODE=true locally), or a personal MCP key.");
  return actor.userId;
}

async function assertWorksExist(db: Db, ids: string[]) {
  const found = new Set((await getWorksByIds(ids, db)).map((w) => w.id));
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length) throw new LectaError("WORK_NOT_FOUND", `Unknown work id(s): ${missing.join(", ")}`, false, { missing });
}

export async function recordCurationSignals(db: Db, userId: string, exhibitionId: string, notes: { workId: string; note: string | null }[], origin: "USER_EXPLICIT" | "MODEL_SUGGESTED") {
  if (!notes.length) return;
  await db.insert(tasteSignals).values(
    notes.map((n) => {
      const tags = n.note ? extractTagsFromText(n.note).map((m) => m.key) : [];
      return { id: newId("sig"), userId, workId: n.workId, exhibitionId, signalType: "CURATED" as const, whyText: n.note, structuredTags: tags.length ? tags : null, origin };
    }),
  );
}

export interface CreateResult {
  exhibition: ExhibitionView;
  created: boolean; // false when an identical requestId was replayed
}

export async function createExhibition(
  input: unknown,
  actor: Actor,
  opts: { origin?: "USER_EXPLICIT" | "MODEL_SUGGESTED" } = {},
  db: Db = getDb(),
): Promise<CreateResult> {
  const parsed = createExhibitionSchema.safeParse(input);
  if (!parsed.success) throw new LectaError("VALIDATION_ERROR", zodMessage(parsed.error));
  const data: CreateExhibitionInput = parsed.data;
  const userId = requireWriter(actor);

  if (new Set(data.workIds).size !== data.workIds.length) throw new LectaError("VALIDATION_ERROR", "workIds contains duplicates");
  const noteWork = (data.curatorNotes ?? []).find((n) => !data.workIds.includes(n.workId));
  if (noteWork) throw new LectaError("VALIDATION_ERROR", `curatorNotes refers to ${noteWork.workId}, which is not in workIds`);

  if (data.requestId) {
    const [prior] = await db.select().from(exhibitions).where(and(eq(exhibitions.ownerId, userId), eq(exhibitions.requestKey, data.requestId)));
    if (prior) return { exhibition: await load(db, prior, actor), created: false };
  }
  await assertWorksExist(db, data.workIds);

  const id = newId("ex");
  const notes = new Map((data.curatorNotes ?? []).map((n) => [n.workId, n.note || null]));
  await db.transaction(async (tx) => {
    const [{ n }] = await tx.select({ n: max(exhibitions.number) }).from(exhibitions);
    await tx.insert(exhibitions).values({
      id, ownerId: userId, title: data.title, description: data.description || null, visibility: "DRAFT",
      number: (n ?? 0) + 1, requestKey: data.requestId ?? null, version: 1,
    });
    await tx.insert(exhibitionItems).values(data.workIds.map((w, i) => ({ id: newId("exi"), exhibitionId: id, workId: w, position: i, curatorNote: notes.get(w) ?? null })));
    await recordCurationSignals(tx, userId, id, data.workIds.map((w) => ({ workId: w, note: notes.get(w) ?? null })), opts.origin ?? "USER_EXPLICIT");
  });
  return { exhibition: await getExhibition(id, actor, db), created: true };
}

export async function updateExhibition(id: string, input: unknown, actor: Actor, db: Db = getDb()): Promise<ExhibitionView> {
  const parsed = patchExhibitionSchema.safeParse(input);
  if (!parsed.success) throw new LectaError("VALIDATION_ERROR", zodMessage(parsed.error));
  const userId = requireWriter(actor);
  const row = await rowOrThrow(db, id);
  if (row.ownerId !== userId) throw new LectaError("FORBIDDEN", "Only the owner can edit this exhibition.");
  const p = parsed.data;
  if (p.expectedVersion && p.expectedVersion !== row.version) {
    throw new LectaError("CONFLICT", "This exhibition changed since you opened it. Reload and try again.", false, { currentVersion: row.version });
  }
  if (p.items) {
    const ids = p.items.map((i) => i.workId);
    if (new Set(ids).size !== ids.length) throw new LectaError("VALIDATION_ERROR", "items contains duplicate works");
    await assertWorksExist(db, ids);
  }
  const isPublic = await db.transaction(async (tx) => {
    const [updated] = await tx.update(exhibitions).set({
      title: p.title ?? row.title,
      description: p.description !== undefined ? p.description || null : row.description,
      curationData: row.curationData && p.description !== undefined ? { ...row.curationData, intro: p.description } : row.curationData,
      version: sql`${exhibitions.version} + 1`,
      updatedAt: new Date(),
    }).where(eq(exhibitions.id, id)).returning({ visibility: exhibitions.visibility });
    if (p.items) {
      await tx.delete(exhibitionItems).where(eq(exhibitionItems.exhibitionId, id));
      await tx.insert(exhibitionItems).values(p.items.map((it, i) => ({ id: newId("exi"), exhibitionId: id, workId: it.workId, position: i, curatorNote: it.curatorNote || null })));
    }
    return updated?.visibility === "PUBLIC";
  });
  if (isPublic) invalidateFeaturedCache();
  return getExhibition(id, actor, db);
}

/**
 * Deletes a curation for good. Only its owner can. Items, uploaded images and curation signals go with it
 * through ON DELETE CASCADE; likes and shelf entries point at it by id only, so they are removed here.
 */
export async function deleteExhibition(id: string, actor: Actor, db: Db = getDb()): Promise<{ id: string; deleted: true }> {
  const userId = requireWriter(actor);
  const row = await rowOrThrow(db, id);
  if (row.ownerId !== userId) throw new LectaError("FORBIDDEN", "Only the owner can delete this exhibition.");
  await db.transaction(async (tx) => {
    await tx.delete(likes).where(and(eq(likes.targetType, "CURATION"), eq(likes.targetId, id)));
    await tx.delete(collectionItems).where(and(eq(collectionItems.targetType, "CURATION"), eq(collectionItems.targetId, id)));
    await tx.delete(exhibitions).where(and(eq(exhibitions.id, id), eq(exhibitions.ownerId, userId)));
  });
  invalidateFeaturedCache();
  return { id, deleted: true };
}

export async function addItem(id: string, input: unknown, actor: Actor, db: Db = getDb()): Promise<ExhibitionView> {
  const parsed = addItemSchema.safeParse(input);
  if (!parsed.success) throw new LectaError("VALIDATION_ERROR", zodMessage(parsed.error));
  const userId = requireWriter(actor);
  const row = await rowOrThrow(db, id);
  if (row.ownerId !== userId) throw new LectaError("FORBIDDEN", "Only the owner can add works to this exhibition.");
  const { workId, curatorNote, fromRecommendation, score, modelVersion } = parsed.data;
  await assertWorksExist(db, [workId]);
  const [dup] = await db.select({ id: exhibitionItems.id }).from(exhibitionItems).where(and(eq(exhibitionItems.exhibitionId, id), eq(exhibitionItems.workId, workId)));
  if (dup) throw new LectaError("CONFLICT", "This work is already in the exhibition.");
  const [{ n }] = await db.select({ n: count() }).from(exhibitionItems).where(eq(exhibitionItems.exhibitionId, id));
  const capacity = row.curationData ? 64 : 16;
  if (n >= capacity) throw new LectaError("VALIDATION_ERROR", `A curation can hold at most ${capacity} works.`);
  const isPublic = await db.transaction(async (tx) => {
    const [{ p }] = await tx.select({ p: max(exhibitionItems.position) }).from(exhibitionItems).where(eq(exhibitionItems.exhibitionId, id));
    await tx.insert(exhibitionItems).values({ id: newId("exi"), exhibitionId: id, workId, position: (p ?? -1) + 1, curatorNote: curatorNote || null });
    const [updated] = await tx.update(exhibitions).set({ version: sql`${exhibitions.version} + 1`, updatedAt: new Date() }).where(eq(exhibitions.id, id))
      .returning({ visibility: exhibitions.visibility });
    if (fromRecommendation) {
      const seeds = await tx.select({ workId: exhibitionItems.workId }).from(exhibitionItems)
        .where(and(eq(exhibitionItems.exhibitionId, id), ne(exhibitionItems.workId, workId))).orderBy(asc(exhibitionItems.position));
      await tx.insert(recommendationEvents).values({
        id: newId("rev"), userId, exhibitionId: id, seedWorkIds: seeds.map((s) => s.workId), candidateWorkId: workId,
        score: score ?? 0, scoreBreakdown: {}, modelVersion: modelVersion ?? "unknown", action: "ADDED",
      });
      await tx.insert(tasteSignals).values({ id: newId("sig"), userId, workId, exhibitionId: id, signalType: "RECOMMENDATION_ADDED", origin: "USER_EXPLICIT" });
    }
    return updated?.visibility === "PUBLIC";
  });
  if (isPublic) invalidateFeaturedCache();
  return getExhibition(id, actor, db);
}
