import { DEFAULT_WEIGHTS, type FeatureKey, type Weights } from "./weights";

export const FEATURE_OF_BREAKDOWN: Record<string, FeatureKey> = { semantic: "S", why: "W", theme: "C", reason: "R", genre: "G", diversity: "D", discovery: "N" };
const KEYS = Object.values(FEATURE_OF_BREAKDOWN);

export interface RecEventRow { userId: string | null; exhibitionId: string | null; candidateWorkId: string; action: string; scoreBreakdown: Record<string, number | null> | string | null; modelVersion: string; createdAt: Date }
export interface Sample { x: Record<FeatureKey, number>; missing: Record<FeatureKey, 0 | 1>; y: 0 | 1 }
export interface Fit { coef: Record<FeatureKey, number>; missingCoef: Record<FeatureKey, number>; intercept: number }

const zeros = <T>(v: T) => Object.fromEntries(KEYS.map((k) => [k, v])) as Record<FeatureKey, T>;

function parseBreakdown(b: RecEventRow["scoreBreakdown"]): Record<string, number | null> {
  if (typeof b === "string") { try { b = JSON.parse(b) as Record<string, number | null>; } catch { return {}; } }
  return b && typeof b === "object" ? b : {};
}

/** One sample per EXPOSED row; y = 1 when an ADDED row for the same user, exhibition and work follows within windowMs. A null exhibition pairs on (user, work). */
export function buildSamples(rows: RecEventRow[], opts: { windowMs?: number } = {}): Sample[] {
  const windowMs = opts.windowMs ?? 24 * 3600_000;
  const added = new Map<string, { ex: string | null; at: number }[]>();
  for (const r of rows) {
    if (r.action !== "ADDED") continue;
    const key = `${r.userId}|${r.candidateWorkId}`;
    (added.get(key) ?? added.set(key, []).get(key)!).push({ ex: r.exhibitionId, at: r.createdAt.getTime() });
  }
  const out: Sample[] = [];
  for (const r of rows) {
    if (r.action !== "EXPOSED") continue;
    const b = parseBreakdown(r.scoreBreakdown), x = zeros(0), missing = zeros<0 | 1>(1);
    for (const [name, k] of Object.entries(FEATURE_OF_BREAKDOWN)) {
      const v = b[name];
      if (typeof v === "number" && Number.isFinite(v)) { x[k] = v; missing[k] = 0; }
    }
    const t = r.createdAt.getTime();
    const hit = (added.get(`${r.userId}|${r.candidateWorkId}`) ?? []).some((a) => (r.exhibitionId === null || a.ex === r.exhibitionId) && a.at >= t && a.at <= t + windowMs);
    out.push({ x, missing, y: hit ? 1 : 0 });
  }
  return out;
}

/** Per-feature mean and std over the samples; std 0 becomes 1 so the feature is left as is. */
function standardise(samples: Sample[]) {
  const n = samples.length, mean = zeros(0), std = zeros(1);
  for (const k of KEYS) {
    mean[k] = samples.reduce((a, s) => a + s.x[k], 0) / n;
    const sd = Math.sqrt(samples.reduce((a, s) => a + (s.x[k] - mean[k]) ** 2, 0) / n);
    std[k] = sd > 0 ? sd : 1;
  }
  return { mean, std };
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/** Standardises x per feature (std 0 is left as is), then full-batch gradient descent with L2 on every coefficient but the intercept. Deterministic. */
export function fitLogistic(samples: Sample[], opts: { l2?: number; lr?: number; iterations?: number } = {}): Fit {
  const { l2 = 0.01, lr = 0.1, iterations = 2000 } = opts;
  const n = samples.length;
  const fit: Fit = { coef: zeros(0), missingCoef: zeros(0), intercept: 0 };
  if (n === 0) return fit;
  const { mean, std } = standardise(samples);
  const z = samples.map((s) => KEYS.map((k) => (s.x[k] - mean[k]) / std[k]));
  const m = samples.map((s) => KEYS.map((k) => s.missing[k]));
  const w = new Array<number>(KEYS.length).fill(0), v = new Array<number>(KEYS.length).fill(0);
  let b = 0;
  for (let it = 0; it < iterations; it++) {
    const gw = new Array<number>(KEYS.length).fill(0), gv = new Array<number>(KEYS.length).fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      let s = b;
      for (let j = 0; j < KEYS.length; j++) s += w[j] * z[i][j] + v[j] * m[i][j];
      const e = sigmoid(s) - samples[i].y;
      gb += e;
      for (let j = 0; j < KEYS.length; j++) { gw[j] += e * z[i][j]; gv[j] += e * m[i][j]; }
    }
    b -= (lr * gb) / n;
    for (let j = 0; j < KEYS.length; j++) {
      w[j] -= lr * (gw[j] / n + l2 * w[j]);
      v[j] -= lr * (gv[j] / n + l2 * v[j]);
    }
  }
  KEYS.forEach((k, j) => { fit.coef[k] = w[j]; fit.missingCoef[k] = v[j]; });
  fit.intercept = b;
  return fit;
}

/** Negative coefficients become 0, the rest are normalised to sum 1; all zero falls back to DEFAULT_WEIGHTS. */
export function toWeights(fit: Fit): Weights {
  const pos = KEYS.map((k) => Math.max(0, fit.coef[k]));
  const sum = pos.reduce((a, c) => a + c, 0);
  if (!(sum > 0)) return { ...DEFAULT_WEIGHTS };
  return Object.fromEntries(KEYS.map((k, j) => [k, pos[j] / sum])) as Weights;
}

/**
 * Keeps every feature alive: a convex mix of the learned weights (share `alpha`) and the prior. With few positives the
 * regression happily puts everything on one feature, which would drop diversity and discovery to zero.
 */
export function blendWeights(learned: Weights, prior: Weights = DEFAULT_WEIGHTS, alpha = 0.5): Weights {
  const a = Math.min(1, Math.max(0, alpha));
  return Object.fromEntries(KEYS.map((k) => [k, a * learned[k] + (1 - a) * prior[k]])) as Weights;
}

function predict(s: Sample, fit: Fit, st: ReturnType<typeof standardise>): number {
  let z = fit.intercept;
  for (const k of KEYS) z += fit.coef[k] * ((s.x[k] - st.mean[k]) / st.std[k]) + fit.missingCoef[k] * s.missing[k];
  return sigmoid(z);
}

export function evaluate(samples: Sample[], fit: Fit): { logLoss: number; baselineLogLoss: number; auc: number | null; samples: number; positives: number } {
  const n = samples.length, positives = samples.reduce((a, s) => a + s.y, 0), eps = 1e-12;
  const st = standardise(samples), p = samples.map((s) => predict(s, fit, st));
  const rate = n ? positives / n : 0;
  const ll = (q: (i: number) => number) => (n ? -samples.reduce((a, s, i) => a + (s.y ? Math.log(Math.max(q(i), eps)) : Math.log(Math.max(1 - q(i), eps))), 0) / n : 0);
  const negatives = n - positives;
  let auc: number | null = null;
  if (positives > 0 && negatives > 0) {
    const order = p.map((_, i) => i).sort((a, c) => p[a] - p[c]);
    const rank = new Array<number>(n);
    for (let i = 0; i < n;) {
      let j = i;
      while (j + 1 < n && p[order[j + 1]] === p[order[i]]) j++;
      for (let t = i; t <= j; t++) rank[order[t]] = (i + j) / 2 + 1;
      i = j + 1;
    }
    const sumPos = samples.reduce((a, s, i) => a + (s.y ? rank[i] : 0), 0);
    auc = (sumPos - (positives * (positives + 1)) / 2) / (positives * negatives);
  }
  return { logLoss: ll((i) => p[i]), baselineLogLoss: ll(() => rate), auc, samples: n, positives };
}

/** learned-v2-YYYYMMDD with the date taken in Asia/Seoul. */
export function versionFor(date: Date): string {
  return `learned-v2-${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(date).replaceAll("-", "")}`;
}
