/**
 * Fills works.genres for works saved before genres existed: the seed works from SEED_GENRES, books (Kakao has no
 * category) by asking Claude to shelve them. Only works with no genres yet are touched, so it is safe to repeat and
 * never overwrites a genre a source or a person has set. Genres stay out of work_tags.
 */
import { and, asc, eq, ne, or, sql } from "drizzle-orm";
import { SEED_GENRES } from "../data/seed-genres";
import type { Db } from "../db";
import { works } from "../schema";
import { BATCH_SIZE, bookGenreAvailable, classifyBooks, type BookToClassify } from "./book-genres";
import { invalidateCatalogCache } from "./catalog-cache";

export type BookClassifier = (books: BookToClassify[]) => Promise<Map<string, string[]>>;

export interface BackfillOptions {
  /** At most this many books are classified. */
  limit?: number;
  dryRun?: boolean;
  log?: (message: string) => void;
  /** Defaults to classifyBooks with the environment's key; tests pass a fake. */
  classify?: BookClassifier;
  /** Whether books can be classified at all (default: ANTHROPIC_API_KEY is set, or a classifier was given). */
  available?: boolean;
}

export interface BackfillResult {
  seed: { updated: number };
  books: { skipped: boolean; classified: number; empty: number; failedBatches: number };
}

const noGenres = or(sql`${works.genres} is null`, sql`jsonb_array_length(${works.genres}) = 0`);

export async function backfillGenres(db: Db, opts: BackfillOptions = {}): Promise<BackfillResult> {
  const { dryRun = false, log = () => {} } = opts;
  const classify = opts.classify ?? ((books) => classifyBooks(books));
  const available = opts.available ?? (opts.classify ? true : bookGenreAvailable());
  const result: BackfillResult = { seed: { updated: 0 }, books: { skipped: !available, classified: 0, empty: 0, failedBatches: 0 } };

  const seeds = await db.select({ id: works.id }).from(works).where(and(eq(works.externalSource, "Lecta editorial"), noGenres));
  for (const { id } of seeds) {
    const genres = SEED_GENRES[id];
    if (!genres?.length) continue;
    if (!dryRun) await db.update(works).set({ genres }).where(eq(works.id, id));
    result.seed.updated++;
  }
  if (result.seed.updated && !dryRun) invalidateCatalogCache();
  log(`seed works: ${result.seed.updated} ${dryRun ? "would get" : "got"} genres`);

  if (!available) {
    log("ANTHROPIC_API_KEY is not set: books skipped");
    return result;
  }

  const books = await db
    .select({ id: works.id, title: works.title, creator: works.creator, synopsis: works.synopsis })
    .from(works)
    .where(and(eq(works.medium, "BOOK"), or(sql`${works.externalSource} is null`, ne(works.externalSource, "Lecta editorial")), noGenres))
    .orderBy(asc(works.createdAt), asc(works.id))
    .limit(opts.limit ?? 1_000_000);
  log(`books without genres: ${books.length}`);

  let firstError: string | undefined;
  for (let i = 0; i < books.length; i += BATCH_SIZE) {
    const batch = books.slice(i, i + BATCH_SIZE);
    try {
      const answer = await classify(batch);
      for (const book of batch) {
        const genres = answer.get(book.id);
        if (!genres?.length) { result.books.empty++; continue; }
        if (!dryRun) await db.update(works).set({ genres }).where(eq(works.id, book.id));
        result.books.classified++;
      }
    } catch (e) {
      result.books.failedBatches++;
      firstError ??= e instanceof Error ? e.message : String(e);
      if (result.books.failedBatches === 1) log(`batch ${i / BATCH_SIZE + 1} failed: ${firstError}`);
    }
    if (!dryRun) invalidateCatalogCache();
    log(`books: ${Math.min(i + BATCH_SIZE, books.length)}/${books.length} (${result.books.classified} classified, ${result.books.empty} left empty, ${result.books.failedBatches} failed batches)`);
  }
  return result;
}
