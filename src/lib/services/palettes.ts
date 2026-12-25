import { and, eq, isNotNull, isNull, lt, or } from "drizzle-orm";
import { getDb, type Db } from "../db";
import { works } from "../schema";
import { paletteFromUrl, type Palette } from "../curation/sample-palette";
import { invalidateCatalogCache } from "./catalog-cache";

/** A cover that could not be read is left alone this long, so one blocked image host does not eat every run. */
const RETRY_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Samples artwork colours for works that have none, so curation covers can take their colour from the works.
 * A failure is recorded in palette_failed_at and that work is skipped until RETRY_AFTER_MS has passed.
 */
export async function extractPalettes(limit: number, opts: { db?: Db; sample?: (url: string) => Promise<Palette | null>; now?: Date; pauseMs?: number } = {}) {
  const db = opts.db ?? getDb();
  const sample = opts.sample ?? ((url: string) => paletteFromUrl(url));
  const now = opts.now ?? new Date();
  const pauseMs = opts.pauseMs ?? 150;
  const rows = await db.select({ id: works.id, url: works.artworkUrl, title: works.title }).from(works)
    .where(and(isNotNull(works.artworkUrl), isNull(works.palette),
      or(isNull(works.paletteFailedAt), lt(works.paletteFailedAt, new Date(now.getTime() - RETRY_AFTER_MS)))))
    .limit(limit);
  let sampled = 0, failed = 0;
  for (const row of rows) {
    const palette = await sample(row.url!);
    if (palette) { await db.update(works).set({ palette, paletteFailedAt: null }).where(eq(works.id, row.id)); sampled++; }
    else { await db.update(works).set({ paletteFailedAt: now }).where(eq(works.id, row.id)); failed++; console.log(`no colours: ${row.title}`); }
    // be a polite guest on the image hosts
    if (pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
  }
  if (sampled) invalidateCatalogCache();
  return { checked: rows.length, sampled, failed };
}
