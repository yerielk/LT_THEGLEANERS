/**
 * Lists the external works that duplicate a hand-entered one (the seed's "Parasite" and TMDB's "기생충"), and with
 * --apply merges each into the hand-entered work: rooms, curation documents, likes, shelves and taste signals move
 * over, then the external row is deleted. Without --apply nothing is written. See src/lib/services/work-twins.ts.
 *
 *   npm run catalog:dedupe              # dry run: print the pairs
 *   npm run catalog:dedupe -- --apply   # merge them (back up the database first)
 */
import { closeDb, databaseUrl } from "../src/lib/db";
import { mergeTwins } from "../src/lib/services/work-twins";
import { loadEnv } from "./env";

const apply = process.argv.includes("--apply");
loadEnv();
const url = new URL(databaseUrl());
console.log(`[catalog:dedupe] postgres://${url.hostname}:${url.port || 5432}${url.pathname}${apply ? "" : " (dry run, nothing is written)"}`);

const pairs = await mergeTwins({ apply });
for (const p of pairs) {
  const refs = Object.entries(p.refs).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(", ") || "no references";
  console.log(`  ${p.skipped ? "SKIP" : apply ? "merged" : "would merge"}  ${p.drop.source}:${p.drop.externalId} "${p.drop.title}" (${p.drop.releaseYear ?? "?"}) -> ${p.keep.id} "${p.keep.title}" (${p.keep.releaseYear ?? "?"})  [${refs}]${p.skipped ? `  ${p.skipped}` : ""}`);
}
const skipped = pairs.filter((p) => p.skipped).length;
console.log(`[catalog:dedupe] ${pairs.length} duplicates found, ${apply ? `${pairs.length - skipped} merged` : `${pairs.length - skipped} would be merged`}, ${skipped} skipped`);
await closeDb();
