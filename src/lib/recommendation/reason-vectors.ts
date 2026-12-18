import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, type Db } from "../db";
import { reasonEmbeddings, workReasonVectors, works } from "../schema";

/**
 * Read side of the reason embeddings (see services/reason-embeddings.ts for the job that writes them).
 * The request path only reads stored vectors: no model is loaded here.
 */
export interface ReasonVectors { model: string; byWork: Map<string, Float64Array> }

const TTL_MS = 60_000;
// one process, one database: the cache needs no key
let cache: { at: number; vectors: ReasonVectors | null } | null = null;

export function invalidateReasonVectorCache(): void { cache = null; }

/** The model with the most rows in work_reason_vectors; null when the table is empty. Cached 60 s per process. */
export async function loadReasonVectors(db: Db = getDb(), opts: { fresh?: boolean } = {}): Promise<ReasonVectors | null> {
  if (!opts.fresh && cache && Date.now() - cache.at < TTL_MS) return cache.vectors;
  const [top] = await db.select({ model: workReasonVectors.model, n: sql<number>`count(*)::int` }).from(workReasonVectors)
    .groupBy(workReasonVectors.model).orderBy(sql`count(*) desc`, workReasonVectors.model).limit(1);
  let vectors: ReasonVectors | null = null;
  if (top) {
    const rows = await db.select({ workId: workReasonVectors.workId, vector: workReasonVectors.vector }).from(workReasonVectors).where(eq(workReasonVectors.model, top.model));
    vectors = { model: top.model, byWork: new Map(rows.map((r) => [r.workId, Float64Array.from(r.vector)])) };
  }
  cache = { at: Date.now(), vectors };
  return vectors;
}

export function cosineF64(a: Float64Array, b: Float64Array): number {
  if (a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** Unit-normalised mean of the given vectors; null when there are none. */
export function meanVector(vs: Float64Array[]): Float64Array | null {
  if (!vs.length) return null;
  const m = new Float64Array(vs[0].length);
  for (const v of vs) for (let i = 0; i < m.length; i++) m[i] += v[i];
  let n = 0;
  for (let i = 0; i < m.length; i++) n += m[i] * m[i];
  n = Math.sqrt(n);
  if (n) for (let i = 0; i < m.length; i++) m[i] /= n;
  return m;
}

export interface ReasonPair { seedWorkId: string; seedTitle: string; seedText: string; candidateText: string; similarity: number }

/** The most similar (seed-side sentence, candidate-side sentence) pair among stored reason rows for `model`. Ties break by text. */
export async function closestReasonPair(db: Db, model: string, seedWorkIds: string[], candidateWorkId: string): Promise<ReasonPair | null> {
  if (!seedWorkIds.length) return null;
  const rows = await db.select({ workId: reasonEmbeddings.workId, text: reasonEmbeddings.text, vector: reasonEmbeddings.vector, title: works.title })
    .from(reasonEmbeddings).innerJoin(works, eq(works.id, reasonEmbeddings.workId))
    .where(and(eq(reasonEmbeddings.model, model), inArray(reasonEmbeddings.workId, [...seedWorkIds, candidateWorkId])));
  const cand = rows.filter((r) => r.workId === candidateWorkId).map((r) => ({ ...r, v: Float64Array.from(r.vector) }));
  const seed = rows.filter((r) => r.workId !== candidateWorkId).map((r) => ({ ...r, v: Float64Array.from(r.vector) }));
  let best: ReasonPair | null = null;
  for (const s of seed) {
    for (const c of cand) {
      const similarity = cosineF64(s.v, c.v);
      const key = (p: ReasonPair) => `${p.seedWorkId}\u0000${p.seedText}\u0000${p.candidateText}`;
      const next = { seedWorkId: s.workId, seedTitle: s.title, seedText: s.text, candidateText: c.text, similarity };
      if (!best || similarity > best.similarity + 1e-12 || (Math.abs(similarity - best.similarity) <= 1e-12 && key(next) < key(best))) best = next;
    }
  }
  return best;
}
