/**
 * The same work entered twice: once by hand (the editorial seed, which has no external id) and once from an
 * outside catalog. "Parasite" in the seed and TMDB's "기생충" are one film, but the external id cannot tell,
 * so they are matched on title, original title, year and creator instead.
 *
 * findTwins() keeps new duplicates out (search results, "+", catalog:import); mergeTwins() folds the ones
 * already saved into the hand-entered work, which keeps its curated metadata and tags.
 */
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { getDb, type Db } from "../db";
import curationManifestJson from "../data/curation-manifest.json" with { type: "json" };
import { normalize } from "../recommendation/tags";
import { collectionItems, exhibitionItems, exhibitions, likes, tasteSignals, workRequests, works } from "../schema";
import { invalidateCatalogCache } from "./catalog-cache";

export interface WorkIdentity {
  medium: string;
  title: string;
  originalTitle: string | null;
  creator: string;
  releaseYear: number | null;
}

/** Title spellings to compare: bracketed edition marks and spaces dropped, so "In Rainbows (Deluxe)" = "inrainbows". */
export function titleKeys(w: Pick<WorkIdentity, "title" | "originalTitle">): string[] {
  const key = (t: string | null) => (t ? normalize(t.replace(/\s*[([［【].*?[)\]］】]\s*/g, " ")).replace(/\s+/g, "") : "");
  return [...new Set([key(w.title), key(w.originalTitle)].filter(Boolean))];
}

/**
 * Same medium and a shared title, and then the same year give or take one (release dates differ by country)
 * or, when a year is missing, the same creator. Different works with one title rarely pass both.
 */
export function isSameWork(a: WorkIdentity, b: WorkIdentity): boolean {
  if (a.medium !== b.medium) return false;
  const titles = new Set(titleKeys(a));
  if (!titleKeys(b).some((t) => titles.has(t))) return false;
  if (a.releaseYear && b.releaseYear) return Math.abs(a.releaseYear - b.releaseYear) <= 1;
  const creator = (s: string) => normalize(s).replace(/\s+/g, "");
  return !!creator(a.creator) && creator(a.creator) === creator(b.creator);
}

const identity = { id: works.id, medium: works.medium, title: works.title, originalTitle: works.originalTitle, creator: works.creator, releaseYear: works.releaseYear };

/** Index of works by title key, for matching many candidates at once. */
function byTitle<T extends WorkIdentity>(list: T[]): Map<string, T[]> {
  const index = new Map<string, T[]>();
  for (const w of list) for (const k of titleKeys(w)) index.set(k, [...(index.get(k) ?? []), w]);
  return index;
}

/** For each candidate (by position) the id of the hand-entered work it duplicates, if any. */
export async function findTwins(candidates: WorkIdentity[], db: Db = getDb()): Promise<(string | null)[]> {
  if (!candidates.length) return [];
  const media = [...new Set(candidates.map((c) => c.medium))] as (typeof works.$inferSelect.medium)[];
  const handEntered = byTitle(await db.select(identity).from(works).where(and(isNull(works.externalId), inArray(works.medium, media))));
  return candidates.map((c) => {
    const near = titleKeys(c).flatMap((k) => handEntered.get(k) ?? []);
    return near.find((w) => isSameWork(w, c))?.id ?? null;
  });
}

export interface TwinPair {
  keep: { id: string; title: string; medium: string; releaseYear: number | null };
  drop: { id: string; title: string; source: string | null; externalId: string | null; releaseYear: number | null };
  refs: { rooms: number; likes: number; saves: number; signals: number };
  /** Why the pair is left alone, when it is. */
  skipped?: string;
}

/** Works the editorial curation manifest names by id: merging one away would stop that curation from seeding. */
function manifestWorkIds(): Set<string> {
  const m = curationManifestJson as { curations?: { works: { id: string }[] }[]; tagEvidence?: { work: { id: string } }[] };
  return new Set([...(m.curations ?? []).flatMap((c) => c.works.map((w) => w.id)), ...(m.tagEvidence ?? []).map((t) => t.work.id)]);
}

/**
 * Finds every saved external work that duplicates a hand-entered one and, with `apply`, merges it: rooms,
 * curation documents, likes, saved shelves and taste signals move to the hand-entered work, then the
 * external row is deleted. Recommendation logs are history and keep the old id. Each pair is one transaction.
 */
export async function mergeTwins(opts: { apply?: boolean } = {}, db: Db = getDb()): Promise<TwinPair[]> {
  const handEntered = byTitle(await db.select(identity).from(works).where(isNull(works.externalId)));
  const external = await db.select({ ...identity, source: works.externalSource, externalId: works.externalId }).from(works).where(isNotNull(works.externalId));
  const inManifest = manifestWorkIds();
  const pairs: TwinPair[] = [];

  for (const drop of external) {
    const keep = titleKeys(drop).flatMap((k) => handEntered.get(k) ?? []).find((w) => isSameWork(w, drop));
    if (!keep) continue;
    const count = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
    const n = sql<number>`count(*)::int`;
    const pair: TwinPair = {
      keep: { id: keep.id, title: keep.title, medium: keep.medium, releaseYear: keep.releaseYear },
      drop: { id: drop.id, title: drop.title, source: drop.source, externalId: drop.externalId, releaseYear: drop.releaseYear },
      refs: {
        rooms: await count(db.select({ n }).from(exhibitionItems).where(eq(exhibitionItems.workId, drop.id))),
        likes: await count(db.select({ n }).from(likes).where(and(eq(likes.targetType, "WORK"), eq(likes.targetId, drop.id)))),
        saves: await count(db.select({ n }).from(collectionItems).where(and(eq(collectionItems.targetType, "WORK"), eq(collectionItems.targetId, drop.id)))),
        signals: await count(db.select({ n }).from(tasteSignals).where(eq(tasteSignals.workId, drop.id))),
      },
    };
    if (inManifest.has(drop.id)) pair.skipped = "named in curation-manifest.json";
    pairs.push(pair);
    if (opts.apply && !pair.skipped) await merge(keep.id, drop.id, db);
  }
  return pairs;
}

async function merge(keepId: string, dropId: string, db: Db) {
  await db.transaction(async (tx) => {
    // rooms: a room that already holds the kept work just loses the duplicate
    await tx.execute(sql`DELETE FROM exhibition_items d WHERE d.work_id = ${dropId}
      AND EXISTS (SELECT 1 FROM exhibition_items k WHERE k.exhibition_id = d.exhibition_id AND k.work_id = ${keepId})`);
    await tx.update(exhibitionItems).set({ workId: keepId }).where(eq(exhibitionItems.workId, dropId));

    // the editor's document names works by id too, and refuses to open with an id that is gone
    const docs = await tx.select({ id: exhibitions.id, doc: exhibitions.curationData }).from(exhibitions)
      .where(sql`${exhibitions.curationData}::text LIKE ${`%"${dropId}"%`}`);
    for (const { id, doc } of docs) {
      if (!doc) continue;
      const hasKeep = doc.items.some((i) => i.id === keepId);
      const items = doc.items.filter((i) => !(hasKeep && i.id === dropId)).map((i) => (i.id === dropId ? { ...i, id: keepId } : i));
      await tx.update(exhibitions).set({ curationData: { ...doc, items } }).where(eq(exhibitions.id, id));
    }

    await tx.execute(sql`DELETE FROM likes d WHERE d.target_type = 'WORK' AND d.target_id = ${dropId}
      AND EXISTS (SELECT 1 FROM likes k WHERE k.user_id = d.user_id AND k.target_type = 'WORK' AND k.target_id = ${keepId})`);
    await tx.update(likes).set({ targetId: keepId }).where(and(eq(likes.targetType, "WORK"), eq(likes.targetId, dropId)));
    await tx.execute(sql`DELETE FROM collection_items d WHERE d.target_type = 'WORK' AND d.target_id = ${dropId}
      AND EXISTS (SELECT 1 FROM collection_items k WHERE k.collection_id = d.collection_id AND k.target_type = 'WORK' AND k.target_id = ${keepId})`);
    await tx.update(collectionItems).set({ targetId: keepId }).where(and(eq(collectionItems.targetType, "WORK"), eq(collectionItems.targetId, dropId)));
    await tx.update(tasteSignals).set({ workId: keepId }).where(eq(tasteSignals.workId, dropId));
    await tx.update(workRequests).set({ workId: keepId }).where(eq(workRequests.workId, dropId));

    // its inferred tags go with it (ON DELETE CASCADE); the kept work has curated ones
    await tx.delete(works).where(eq(works.id, dropId));
  });
  invalidateCatalogCache();
}
