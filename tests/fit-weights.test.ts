import { describe, it, expect } from "vitest";
import { DEFAULT_WEIGHTS, type FeatureKey } from "../src/lib/recommendation/weights";
import { blendWeights, buildSamples, evaluate, fitLogistic, toWeights, versionFor, type RecEventRow } from "../src/lib/recommendation/fit";

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const T0 = Date.UTC(2026, 11, 1);
const HOUR = 3600_000;
const row = (o: Partial<RecEventRow>): RecEventRow => ({ userId: "u1", exhibitionId: "e1", candidateWorkId: "w1", action: "EXPOSED", scoreBreakdown: {}, modelVersion: "coldstart-v2", createdAt: new Date(T0), ...o });

/** 400 exposures: adds are likely when semantic is high, discovery is noise. */
function syntheticRows(): RecEventRow[] {
  const rand = mulberry32(42);
  const rows: RecEventRow[] = [];
  for (let i = 0; i < 400; i++) {
    const semantic = rand(), discovery = rand();
    const createdAt = new Date(T0 + i * 60_000);
    const base = { userId: `u${i}`, exhibitionId: `e${i}`, candidateWorkId: `w${i}` };
    rows.push(row({ ...base, createdAt, scoreBreakdown: { semantic, why: null, theme: null, reason: null, diversity: 0.5, discovery } }));
    if (rand() < (semantic > 0.6 ? 0.6 : 0.05)) rows.push(row({ ...base, action: "ADDED", createdAt: new Date(createdAt.getTime() + HOUR) }));
  }
  return rows;
}

describe("fit weights", () => {
  it("labels exposures by a later ADDED within the window", () => {
    const s = buildSamples([
      row({ candidateWorkId: "a" }), row({ candidateWorkId: "b" }),
      row({ candidateWorkId: "a", action: "ADDED", createdAt: new Date(T0 + HOUR) }),
      row({ candidateWorkId: "b", action: "ADDED", createdAt: new Date(T0 + 30 * HOUR) }),
    ]);
    expect(s.map((x) => x.y)).toEqual([1, 0]);
  });
  it("accepts old breakdowns without the reason key", () => {
    const [s] = buildSamples([row({ scoreBreakdown: { semantic: 0.4, why: 0.2, theme: 0.1, diversity: 0.5, discovery: 0.3 } })]);
    expect(s.missing.R).toBe(1);
    expect(s.x.R).toBe(0);
    expect(s.missing.S).toBe(0);
    expect(s.x.S).toBe(0.4);
  });
  it("parses a JSON-string breakdown from the export", () => {
    const [s] = buildSamples([row({ scoreBreakdown: JSON.stringify({ semantic: 0.7, why: null }) })]);
    expect(s.x.S).toBe(0.7);
    expect(s.missing.W).toBe(1);
  });
  it("learns a larger weight for the feature that predicts adds", () => {
    const fit = fitLogistic(buildSamples(syntheticRows()));
    const w = toWeights(fit);
    console.log("learned weights", JSON.stringify(w), "coef", JSON.stringify(fit.coef));
    expect(w.S).toBeGreaterThan(w.N);
    expect(Object.values(w).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });
  it("beats the constant baseline on log-loss", () => {
    const s = buildSamples(syntheticRows());
    const e = evaluate(s, fitLogistic(s));
    expect(e.logLoss).toBeLessThan(e.baselineLogLoss);
    expect(e.auc).toBeGreaterThan(0.7);
  });
  it("falls back to defaults when every coefficient is non-positive", () => {
    const zero = Object.fromEntries((["S", "W", "C", "R", "G", "D", "N"] as FeatureKey[]).map((k) => [k, -0.1])) as Record<FeatureKey, number>;
    expect(toWeights({ coef: zero, missingCoef: zero, intercept: 0 })).toEqual(DEFAULT_WEIGHTS);
  });
  it("formats the version in Asia/Seoul", () => {
    expect(versionFor(new Date("2026-12-19T16:00:00Z"))).toBe("learned-v2-20261220");
  });

  it("blendWeights keeps every feature above zero and sums to one", () => {
    const learned = { S: 1, W: 0, C: 0, R: 0, G: 0, D: 0, N: 0 };
    const w = blendWeights(learned, undefined, 0.5);
    expect(w.S).toBeCloseTo(0.64, 6);
    expect(w.D).toBeCloseTo(0.035, 6);
    expect(Object.values(w).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(blendWeights(learned, undefined, 1)).toEqual(learned);
  });
});
