/**
 * Fills genres on works saved before genres existed. Safe to re-run: only works without genres are touched.
 *
 *   npm run genres:backfill                       # seed works, then every book without genres, into DATABASE_URL
 *   npm run genres:backfill -- --dry-run          # classify and count, write nothing
 *   npm run genres:backfill -- --limit 100        # classify at most 100 books
 *   npm run genres:backfill -- --env ../../.env   # read keys from another env file
 *
 * Seed works get their genres from src/lib/data/seed-genres.ts, books are classified by Claude from title, creator and
 * synopsis, 50 per request (needs ANTHROPIC_API_KEY; without it only the seed part runs). Exits 1 if a batch failed.
 */
import path from "node:path";
import { closeDb, databaseUrl, getDb } from "../src/lib/db";
import { backfillGenres } from "../src/lib/services/genre-backfill";
import { loadEnv } from "./env";

const args = process.argv.slice(2);
const arg = (name: string) => { const i = args.indexOf(`--${name}`); return i < 0 ? undefined : args[i + 1]; };
loadEnv(arg("env") ? path.resolve(arg("env")!) : undefined);

const url = new URL(databaseUrl());
const log = (m: string) => console.log(`[genres:backfill] ${m}`);
log(`postgres://${url.hostname}:${url.port || 5432}${url.pathname}`);

const limit = arg("limit") === undefined ? undefined : Math.floor(Number(arg("limit")));
if (limit !== undefined && !(limit >= 0)) { log("--limit must be a number"); process.exit(2); }
const dryRun = args.includes("--dry-run");

const started = Date.now();
try {
  const r = await backfillGenres(getDb(), { limit, dryRun, log });
  log(`${dryRun ? "DRY RUN, nothing written. " : ""}seed: ${r.seed.updated} updated`);
  log(r.books.skipped ? "books: skipped (ANTHROPIC_API_KEY is not set)" : `books: ${r.books.classified} classified, ${r.books.empty} left empty, ${r.books.failedBatches} failed batches`);
  log(`done in ${Math.round((Date.now() - started) / 1000)}s`);
  await closeDb();
  process.exit(r.books.failedBatches ? 1 : 0);
} catch (e) {
  log(`FAILED, ${e instanceof Error ? e.message : String(e)}`);
  await closeDb();
  process.exit(1);
}
