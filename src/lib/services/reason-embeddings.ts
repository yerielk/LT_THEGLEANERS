import { createHash } from "node:crypto";
import { and, eq, inArray, or } from "drizzle-orm";
import { getDb, newId, type Db } from "../db";
import { exhibitionItems, exhibitions, reasonEmbeddings, workReasonVectors } from "../schema";
import { normalise, type Embedder } from "../embeddings/provider";

export type ReasonSource = "EXHIBITION_NOTE" | "EDITORIAL_REASON";
export interface ReasonText { sourceId: string; workId: string; exhibitionId: string; source: ReasonSource; text: string; }
export const MAX_REASON_CHARS = 1000;

/** Notes of PUBLIC exhibitions (EXHIBITION_NOTE) and of editorial exhibitions regardless of visibility (EDITORIAL_REASON); trimmed, whitespace-only dropped, truncated to MAX_REASON_CHARS. sourceId = exhibition_items.id. */
export async function collectReasonTexts(db: Db = getDb()): Promise<ReasonText[]> {
  const rows = await db
    .select({
      sourceId: exhibitionItems.id, workId: exhibitionItems.workId, exhibitionId: exhibitionItems.exhibitionId,
      note: exhibitionItems.curatorNote, editorial: exhibitions.isEditorial,
    })
    .from(exhibitionItems)
    .innerJoin(exhibitions, eq(exhibitions.id, exhibitionItems.exhibitionId))
    .where(or(eq(exhibitions.isEditorial, true), eq(exhibitions.visibility, "PUBLIC")));
  const out: ReasonText[] = [];
  for (const r of rows) {
    const text = (r.note ?? "").trim();
    // letters or digits required: punctuation-only notes would embed to noise
    if (!/[\p{L}\p{N}]/u.test(text)) continue;
    out.push({
      sourceId: r.sourceId, workId: r.workId, exhibitionId: r.exhibitionId,
      source: r.editorial ? "EDITORIAL_REASON" : "EXHIBITION_NOTE",
      text: Array.from(text).slice(0, MAX_REASON_CHARS).join("").trim(),
    });
  }
  return out.sort((a, b) => (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0));
}

/** sha256 hex of the trimmed text. */
export function textHash(text: string): string {
  return createHash("sha256").update(text.trim()).digest("hex");
}

function chunk<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

/** Embeds texts whose (sourceId, model) is missing or whose text_hash changed; deletes rows for sourceIds no longer collected (same model); then rebuilds work_reason_vectors for that model as the normalised mean. */
export async function syncReasonEmbeddings(
  embedder: Embedder,
  db: Db = getDb(),
  opts: { batchSize?: number } = {},
): Promise<{ embedded: number; kept: number; removed: number; works: number }> {
  const batchSize = Math.max(1, opts.batchSize ?? 32);
  const model = embedder.model;
  const texts = await collectReasonTexts(db);
  const existing = await db.select({ sourceId: reasonEmbeddings.sourceId, textHash: reasonEmbeddings.textHash }).from(reasonEmbeddings).where(eq(reasonEmbeddings.model, model));
  const hashBySource = new Map(existing.map((e) => [e.sourceId, e.textHash]));
  const collected = new Set(texts.map((t) => t.sourceId));

  const todo = texts.filter((t) => hashBySource.get(t.sourceId) !== textHash(t.text));
  const kept = texts.length - todo.length;
  const stale = existing.filter((e) => !collected.has(e.sourceId)).map((e) => e.sourceId);

  let embedded = 0;
  for (const batch of chunk(todo, batchSize)) {
    const vectors = await embedder.embed(batch.map((t) => t.text));
    if (vectors.length !== batch.length) throw new Error(`embedder returned ${vectors.length} vectors for ${batch.length} texts`);
    await db.transaction(async (tx) => {
      await tx.delete(reasonEmbeddings).where(and(eq(reasonEmbeddings.model, model), inArray(reasonEmbeddings.sourceId, batch.map((t) => t.sourceId))));
      await tx.insert(reasonEmbeddings).values(batch.map((t, i) => ({
        id: newId("remb"), workId: t.workId, exhibitionId: t.exhibitionId, source: t.source, sourceId: t.sourceId,
        text: t.text, textHash: textHash(t.text), model, vector: vectors[i],
      })));
    });
    embedded += batch.length;
  }

  let removed = 0;
  for (const ids of chunk(stale, 500)) {
    await db.delete(reasonEmbeddings).where(and(eq(reasonEmbeddings.model, model), inArray(reasonEmbeddings.sourceId, ids)));
    removed += ids.length;
  }

  // rebuild one normalised mean vector per work for this model
  const rows = await db.select({ workId: reasonEmbeddings.workId, vector: reasonEmbeddings.vector }).from(reasonEmbeddings).where(eq(reasonEmbeddings.model, model));
  const sums = new Map<string, { sum: number[]; n: number }>();
  for (const r of rows) {
    const cur = sums.get(r.workId);
    if (!cur) { sums.set(r.workId, { sum: r.vector.slice(), n: 1 }); continue; }
    if (cur.sum.length !== r.vector.length) throw new Error(`mixed vector sizes for work ${r.workId} and model ${model}`);
    for (let i = 0; i < cur.sum.length; i++) cur.sum[i] += r.vector[i];
    cur.n += 1;
  }
  const means = [...sums.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([workId, { sum, n }]) => ({
    workId, model, vector: normalise(sum.map((x) => x / n)), reasonCount: n, updatedAt: new Date(),
  }));
  await db.transaction(async (tx) => {
    await tx.delete(workReasonVectors).where(eq(workReasonVectors.model, model));
    for (const part of chunk(means, 200)) await tx.insert(workReasonVectors).values(part);
  });

  return { embedded, kept, removed, works: means.length };
}
