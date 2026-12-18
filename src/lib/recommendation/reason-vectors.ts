import { eq, sql } from "drizzle-orm";
import { getDb, type Db } from "../db";
import { reasonEmbeddings } from "../schema";

/**
 * Read side of the reason embeddings (see services/reason-embeddings.ts for the job that writes them).
 * The request path only reads stored vectors: no model is loaded here.
 *
 * Vectors are centred before any cosine: sentence embeddings of short notes share a large common component
 * (raw cosines between unrelated notes sit around 0.85 for multilingual-e5-small), and a few "hub" sentences
 * end up close to everything. Subtracting the mean of all stored sentence vectors removes that component.
 *
 * Feature R is the best (seed sentence, candidate sentence) pair, so a non-zero R always comes with the two
 * sentences that produced it: the score is the quote.
 */
export type ReasonSource = "EDITORIAL_REASON" | "EXHIBITION_NOTE";

export interface ReasonSentence {
  id: string;
  workId: string;
  source: ReasonSource;
  text: string;
  /** Centred and unit-normalised. */
  vec: Float64Array;
}

export interface ReasonVectors {
  model: string;
  /** Mean of every stored sentence vector for the model (raw, not normalised). */
  centroid: Float64Array;
  /** Stored sentences per work, in id order. */
  byWork: Map<string, ReasonSentence[]>;
}

/** Centred cosine a quoted pair must reach; below this the echo is noise (about the top 0.5% of work pairs on the editorial notes). */
export const REASON_MIN_MATCH = 0.33;
/** Centred cosine at which R reaches 1: the closest pairs on the editorial notes sit near 0.48. See docs/taste-engine-v2.md. */
export const REASON_FULL_MATCH = 0.5;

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
 * The model named by LECTA_EMBEDDING_MODEL when it has rows, else the one with the most rows in reason_embeddings;
 * null when the table is empty. Cached 60 s per process; opts.fresh bypasses the cache.
 */
export async function loadReasonVectors(db: Db = getDb(), opts: { fresh?: boolean } = {}): Promise<ReasonVectors | null> {
  if (!opts.fresh && cache && Date.now() - cache.at < TTL_MS) return cache.vectors;
  const counts = await db.select({ model: reasonEmbeddings.model, n: sql<number>`count(*)::int` }).from(reasonEmbeddings)
    .groupBy(reasonEmbeddings.model).orderBy(sql`count(*) desc`, reasonEmbeddings.model);
  const preferred = process.env.LECTA_EMBEDDING_MODEL?.trim();
  const model = counts.find((c) => c.model === preferred)?.model ?? counts[0]?.model;
  let vectors: ReasonVectors | null = null;
  if (model) {
    const rows = await db.select({ id: reasonEmbeddings.id, workId: reasonEmbeddings.workId, source: reasonEmbeddings.source, text: reasonEmbeddings.text, vector: reasonEmbeddings.vector })
      .from(reasonEmbeddings).where(eq(reasonEmbeddings.model, model)).orderBy(reasonEmbeddings.id);
    const dim = rows[0]?.vector.length ?? 0;
    const centroid = new Float64Array(dim);
    for (const r of rows) for (let i = 0; i < dim; i++) centroid[i] += (r.vector[i] ?? 0) / rows.length;
    const byWork = new Map<string, ReasonSentence[]>();
    for (const r of rows) {
      const s: ReasonSentence = { id: r.id, workId: r.workId, source: r.source as ReasonSource, text: r.text, vec: centred(r.vector, centroid) };
      byWork.set(r.workId, [...(byWork.get(r.workId) ?? []), s]);
    }
    vectors = { model, centroid, byWork };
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

export interface ReasonPair { seed: ReasonSentence; candidate: ReasonSentence; similarity: number }

export interface ReasonMatch {
  /** Feature R in [0, 1]: 0 below REASON_MIN_MATCH, 1 at REASON_FULL_MATCH. */
  score: number;
  /** The pair behind the score; null when no pair reaches REASON_MIN_MATCH (then score is 0). */
  pair: ReasonPair | null;
}

/** R from the centred cosine of the closest pair, rescaled so REASON_MIN_MATCH is 0 and REASON_FULL_MATCH is 1. */
export function reasonScoreOf(similarity: number): number {
  return Math.min(1, Math.max(0, (similarity - REASON_MIN_MATCH) / (REASON_FULL_MATCH - REASON_MIN_MATCH)));
}

/**
 * The closest (seed-side sentence, candidate-side sentence) pair by centred cosine, and R from it.
 * null when none of the seeds, or the candidate, has a stored sentence. Ties break by sentence ids.
 */
export function reasonMatch(vectors: ReasonVectors, seedWorkIds: string[], candidateWorkId: string): ReasonMatch | null {
  const cand = vectors.byWork.get(candidateWorkId);
  const seeds = seedWorkIds.filter((id) => id !== candidateWorkId).flatMap((id) => vectors.byWork.get(id) ?? []);
  if (!cand?.length || !seeds.length) return null;
  let best: ReasonPair | null = null;
  for (const s of seeds) {
    for (const c of cand) {
      const similarity = cosineF64(s.vec, c.vec);
      const tie = best && Math.abs(similarity - best.similarity) <= 1e-12 && `${s.id}\u0000${c.id}` < `${best.seed.id}\u0000${best.candidate.id}`;
      if (!best || similarity > best.similarity + 1e-12 || tie) best = { seed: s, candidate: c, similarity };
    }
  }
  const score = reasonScoreOf(best!.similarity);
  return { score, pair: score > 0 ? best : null };
}
