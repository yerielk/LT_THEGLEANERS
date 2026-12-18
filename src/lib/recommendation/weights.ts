import { eq, ne } from "drizzle-orm";
import { getDb, type Db } from "../db";
import { recommendationModels } from "../schema";

export type FeatureKey = "S" | "W" | "C" | "R" | "G" | "D" | "N";
export type Weights = Record<FeatureKey, number>;

// G (shared genre) is coarse evidence, so it gets the smallest share; the rest keep their earlier proportions
export const DEFAULT_WEIGHTS: Weights = { S: 0.28, W: 0.18, C: 0.14, R: 0.18, G: 0.08, D: 0.07, N: 0.07 };
export const BASELINE_VERSION = "coldstart-v2";

export interface ActiveModel { version: string; weights: Weights }

const TTL_MS = 60_000;
// One process talks to one database, so the cache needs no key.
let cache: { at: number; model: ActiveModel } | null = null;

export function invalidateModelCache(): void { cache = null; }

/** Keeps only known keys with finite numbers, so a hand-edited row cannot put NaN into a score. */
function completeWeights(raw: Record<string, number>): Weights {
  const w = { ...DEFAULT_WEIGHTS };
  for (const k of Object.keys(w) as FeatureKey[]) if (Number.isFinite(raw[k]) && raw[k] >= 0) w[k] = raw[k];
  return w;
}

/** Active row or the baseline; cached 60 s per process. Missing keys take DEFAULT_WEIGHTS. */
export async function loadActiveModel(db: Db = getDb(), opts: { fresh?: boolean } = {}): Promise<ActiveModel> {
  if (!opts.fresh && cache && Date.now() - cache.at < TTL_MS) return cache.model;
  const [row] = await db.select().from(recommendationModels).where(eq(recommendationModels.active, true)).limit(1);
  const model: ActiveModel = row ? { version: row.version, weights: completeWeights(row.weights) } : { version: BASELINE_VERSION, weights: { ...DEFAULT_WEIGHTS } };
  cache = { at: Date.now(), model };
  return model;
}

/** Upserts by version. With activate, every other row is deactivated in the same transaction (the partial unique index allows one active). */
export async function saveModel(
  db: Db,
  m: { version: string; weights: Partial<Weights>; metrics?: Record<string, number | null>; sampleCount?: number; note?: string; activate: boolean },
): Promise<void> {
  const values = { version: m.version, weights: m.weights as Record<string, number>, metrics: m.metrics ?? {}, sampleCount: m.sampleCount ?? 0, note: m.note ?? null };
  await db.transaction(async (tx) => {
    if (m.activate) await tx.update(recommendationModels).set({ active: false }).where(ne(recommendationModels.version, m.version));
    await tx.insert(recommendationModels).values({ ...values, active: m.activate })
      .onConflictDoUpdate({ target: recommendationModels.version, set: { ...values, ...(m.activate ? { active: true } : {}) } });
  });
  invalidateModelCache();
}
