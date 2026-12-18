import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, type Db } from "../db";
import { reasonEmbeddings, workReasonVectors, works } from "../schema";

/**
 * Read side of the reason embeddings (see services/reason-embeddings.ts for the job that writes them).
 * The request path only reads stored vectors: no model is loaded here.
 *
 * Vectors are centred before any cosine: sentence embeddings of short notes share a large common component
 * (raw cosines between unrelated notes sit around 0.85 for multilingual-e5-small), and a few "hub" sentences
 * end up close to everything. Subtracting the mean of all stored sentence vectors removes that component.
 */
export interface ReasonVectors {
  model: string;
  /** Mean of every stored sentence vector for the model (raw, not normalised). */
  centroid: Float64Array;
  /** Per-work mean vectors, centred and unit-normalised. */
  byWork: Map<string, Float64Array>;
}

/** Centred cosine of 0.4 between a candidate and the seeds' mean counts as a full match; see the calibration note in docs/taste-engine-v2.md. */
export const REASON_FULL_MATCH = 0.4;

const TTL_MS = 60_000;
// one process, one database: the cache needs no key
let cache: { at: number; vectors: ReasonVectors | null } | null = null;

export function invalidateReasonVectorCache(): void { cache = null; }

export function centred(v: ArrayLike<number>, centroid: Float64Array): Float64Array {
  const out = new Float64Array(v.length);
  let n = 0;
  for (let i = 0; i < v.length; i++) { out[i] = v[i] - (centroid[i] ?? 0); n += out[i] * out[i]; }
  n = Math.sqrt(n);
  if (n) for (let i = 0; i < out.length; i++) out[i] /= n;
  return out;
}

/**
 * The model named by LECTA_EMBEDDING_MODEL when it has rows, else the one with the most rows in work_reason_vectors;
 * null when the table is empty. Cached 60 s per process; opts.fresh bypasses the cache.
 */
export async function loadReasonVectors(db: Db = getDb(), opts: { fresh?: boolean } = {}): Promise<ReasonVectors | null> {
  if (!opts.fresh && cache && Date.now() - cache.at < TTL_MS) return cache.vectors;
  const counts = await db.select({ model: workReasonVectors.model, n: sql<number>`count(*)::int` }).from(workReasonVectors)
    .groupBy(workReasonVectors.model).orderBy(sql`count(*) desc`, workReasonVectors.model);
  const preferred = process.env.LECTA_EMBEDDING_MODEL?.trim();
  const model = counts.find((c) => c.model === preferred)?.model ?? counts[0]?.model;
  let vectors: ReasonVectors | null = null;
  if (model) {
    const sentences = await db.select({ vector: reasonEmbeddings.vector }).from(reasonEmbeddings).where(eq(reasonEmbeddings.model, model));
    const rows = await db.select({ workId: workReasonVectors.workId, vector: workReasonVectors.vector }).from(workReasonVectors).where(eq(workReasonVectors.model, model));
    const dim = rows[0]?.vector.length ?? 0;
    const centroid = new Float64Array(dim);
    for (const s of sentences) for (let i = 0; i < dim; i++) centroid[i] += (s.vector[i] ?? 0) / sentences.length;
    vectors = { model, centroid, byWork: new Map(rows.map((r) => [r.workId, centred(r.vector, centroid)])) };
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

/** The seeds' mean reason vector, or null when none of them has one. */
export function seedReasonVector(vectors: ReasonVectors, seedWorkIds: string[]): Float64Array | null {
  return meanVector(seedWorkIds.map((id) => vectors.byWork.get(id)).filter((v): v is Float64Array => !!v));
}

/** Feature R in [0, 1]: centred cosine to the seeds' mean, scaled so REASON_FULL_MATCH is 1. null when either side has no vector. */
export function reasonScore(seedVec: Float64Array | null, vectors: ReasonVectors, candidateWorkId: string): number | null {
  const cand = vectors.byWork.get(candidateWorkId);
  if (!seedVec || !cand) return null;
  return Math.min(1, Math.max(0, cosineF64(seedVec, cand) / REASON_FULL_MATCH));
}

export interface ReasonPair { seedWorkId: string; seedTitle: string; seedText: string; candidateText: string; similarity: number }

/** The most similar (seed-side sentence, candidate-side sentence) pair among stored reason rows, by centred cosine. Ties break by text. */
export async function closestReasonPair(db: Db, vectors: ReasonVectors, seedWorkIds: string[], candidateWorkId: string): Promise<ReasonPair | null> {
  if (!seedWorkIds.length) return null;
  const rows = await db.select({ workId: reasonEmbeddings.workId, text: reasonEmbeddings.text, vector: reasonEmbeddings.vector, title: works.title })
    .from(reasonEmbeddings).innerJoin(works, eq(works.id, reasonEmbeddings.workId))
    .where(and(eq(reasonEmbeddings.model, vectors.model), inArray(reasonEmbeddings.workId, [...seedWorkIds, candidateWorkId])));
  const cand = rows.filter((r) => r.workId === candidateWorkId).map((r) => ({ ...r, v: centred(r.vector, vectors.centroid) }));
  const seed = rows.filter((r) => r.workId !== candidateWorkId).map((r) => ({ ...r, v: centred(r.vector, vectors.centroid) }));
  const key = (p: ReasonPair) => `${p.seedWorkId}\u0000${p.seedText}\u0000${p.candidateText}`;
  let best: ReasonPair | null = null;
  for (const s of seed) {
    for (const c of cand) {
      const similarity = cosineF64(s.v, c.v);
      const next = { seedWorkId: s.workId, seedTitle: s.title, seedText: s.text, candidateText: c.text, similarity };
      if (!best || similarity > best.similarity + 1e-12 || (Math.abs(similarity - best.similarity) <= 1e-12 && key(next) < key(best))) best = next;
    }
  }
  return best;
}
