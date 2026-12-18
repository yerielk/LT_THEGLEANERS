/** Fits score weights from recommendation_events (Postgres, or an S3 export directory) and saves a model version. */
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { and, gte, inArray } from "drizzle-orm";
import { closeDb, getDb } from "../src/lib/db";
import { recommendationEvents } from "../src/lib/schema";
import { blendWeights, buildSamples, evaluate, fitLogistic, toWeights, versionFor, type RecEventRow } from "../src/lib/recommendation/fit";
import { saveModel } from "../src/lib/recommendation/weights";
import { loadEnv } from "./env";

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function readExport(dir: string, since?: Date): RecEventRow[] {
  const root = path.join(dir, "recommendation_events");
  const rows: RecEventRow[] = [];
  for (const d of fs.readdirSync(root).filter((n) => n.startsWith("dt=")).sort()) {
    const file = path.join(root, d, "part.ndjson.gz");
    if (!fs.existsSync(file)) continue;
    for (const line of gunzipSync(fs.readFileSync(file)).toString("utf8").split("\n")) {
      if (!line.trim()) continue;
      const r = JSON.parse(line);
      const createdAt = new Date(r.created_at);
      if (since && createdAt < since) continue;
      rows.push({ userId: r.user_id ?? null, exhibitionId: r.exhibition_id ?? null, candidateWorkId: r.candidate_work_id, action: r.action, scoreBreakdown: r.score_breakdown ?? null, modelVersion: r.model_version, createdAt });
    }
  }
  return rows;
}

loadEnv();
const exportDir = flag("export-dir");
const minPositives = Number(flag("min-positives") ?? 30);
const activateRequested = process.argv.includes("--activate");
const sinceArg = flag("since");
const since = sinceArg ? new Date(`${sinceArg}T00:00:00+09:00`) : undefined;
if (since && Number.isNaN(since.getTime())) throw new Error(`--since must be YYYY-MM-DD, got ${sinceArg}`);
const db = getDb();

const rows = exportDir
  ? readExport(exportDir, since)
  : await db.select().from(recommendationEvents)
      .where(and(inArray(recommendationEvents.action, ["EXPOSED", "ADDED"]), since ? gte(recommendationEvents.createdAt, since) : undefined));

const samples = buildSamples(rows);
const fit = fitLogistic(samples);
// --shrink is the learned share; the rest stays with the defaults so no feature is switched off
const shrink = Number(flag("shrink") ?? 0.5);
if (!(shrink >= 0 && shrink <= 1)) throw new Error(`--shrink must be between 0 and 1, got ${flag("shrink")}`);
const learned = toWeights(fit);
const weights = blendWeights(learned, undefined, shrink);
const ev = evaluate(samples, fit);
const version = flag("version") ?? versionFor(new Date());
const f = (v: number) => v.toFixed(4);

console.log(`samples: ${ev.samples}, positives: ${ev.positives}`);
console.log(`coefficients (standardised): ${Object.entries(fit.coef).map(([k, v]) => `${k} ${f(v)}`).join(", ")}, intercept ${f(fit.intercept)}`);
console.log(`missing indicators: ${Object.entries(fit.missingCoef).map(([k, v]) => `${k} ${f(v)}`).join(", ")}`);
console.log(`learned weights: ${Object.entries(learned).map(([k, v]) => `${k} ${f(v)}`).join(", ")}`);
console.log(`weights (learned share ${shrink}): ${Object.entries(weights).map(([k, v]) => `${k} ${f(v)}`).join(", ")}`);
console.log(`log-loss: ${f(ev.logLoss)} (constant baseline ${f(ev.baselineLogLoss)}), AUC: ${ev.auc === null ? "n/a" : f(ev.auc)}`);

const activate = activateRequested && ev.positives >= minPositives;
await saveModel(db, {
  version, weights,
  metrics: { logLoss: ev.logLoss, baselineLogLoss: ev.baselineLogLoss, auc: ev.auc },
  sampleCount: ev.samples,
  note: `positives ${ev.positives}, learned share ${shrink}${exportDir ? `, export ${exportDir}` : ""}${sinceArg ? `, since ${sinceArg}` : ""}`,
  activate,
});
console.log(activate ? `saved and activated ${version}` : `saved ${version}`);
if (activateRequested && !activate) console.log(`not activated: ${ev.positives} positives < ${minPositives}`);
await closeDb();
