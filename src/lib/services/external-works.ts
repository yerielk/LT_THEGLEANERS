/**
 * Saving a work found in an external catalog into ours.
 *
 * The client only names the work (source + id); the metadata always comes from the source itself, never
 * from the request. Sources whose terms forbid keeping metadata get an expiry, and refreshExpiredWorks()
 * refetches those by id.
 */
import { and, asc, eq, inArray, isNotNull, lte, or, sql } from "drizzle-orm";
import { refreshInferredTags } from "./inferred-tags";
import { paletteFromUrl } from "../curation/sample-palette";
import { z } from "zod";
import { getDb, newId, type Db } from "../db";
import { works } from "../schema";
import { defaultProviders } from "../external/registry";
import { EXTERNAL_MEDIA, EXTERNAL_SOURCES, SOURCE_POLICY, externalWorkSchema, type ExternalMedium, type ExternalProvider, type ExternalWork } from "../external/types";
import { zodMessage } from "../validators";
import type { Actor } from "./actor";
import { invalidateCatalogCache } from "./catalog-cache";
import { LectaError } from "./errors";
import { getWork, type WorkView } from "./works";
import { findTwins } from "./work-twins";

export const externalSearchQuerySchema = z.object({
  q: z.string().trim().min(1, "q is required").max(80),
  medium: z.enum(EXTERNAL_MEDIA).optional(),
  limit: z.coerce.number().int().min(1).max(20).default(8),
});

export const saveExternalSchema = z.object({
  source: z.enum(EXTERNAL_SOURCES),
  externalId: z.string().trim().min(1).max(128),
  medium: z.enum(EXTERNAL_MEDIA),
  /** Needed only by sources that cannot look a work up by id alone (서울시 문화행사). */
  title: z.string().trim().max(200).optional(),
});

interface Deps {
  db?: Db;
  providers?: ExternalProvider[];
  now?: () => Date;
}

function columns(w: ExternalWork) {
  return {
    medium: w.medium,
    title: w.title,
    originalTitle: w.originalTitle,
    creator: w.creator,
    releaseYear: w.releaseYear,
    synopsis: w.synopsis,
    artworkUrl: w.artwork?.url ?? null,
    artworkSource: w.artwork?.credit ?? null,
    artworkLicenseNote: SOURCE_POLICY[w.source].attribution,
    sourceUrl: w.sourceUrl,
    album: w.album ?? null,
    license: w.license,
    metadataFetchedAt: new Date(w.fetchedAt),
    metadataExpiresAt: w.expiresAt ? new Date(w.expiresAt) : null,
    event: w.event ?? null,
    // undefined leaves the column alone on update, so a refresh from a source without genres (Kakao) keeps the genres we classified
    genres: w.genres?.length ? w.genres : undefined,
    metadataStatus: "VERIFIED" as const,
  };
}

async function fetchFromSource(providers: ExternalProvider[], source: ExternalWork["source"], externalId: string, medium: ExternalWork["medium"], title?: string) {
  const provider = providers.find((p) => p.source === source);
  if (!provider) throw new LectaError("VALIDATION_ERROR", `${source} is not available`);
  const found = await provider.lookup(externalId, medium, { title });
  return found ? externalWorkSchema.parse(found) : null;
}

/**
 * Drops the works that are already in our catalog: those show up in the catalog search itself. That includes
 * works entered by hand under another title, such as the seed's "Parasite" for TMDB's "기생충" (see work-twins.ts).
 */
export async function withoutSaved(found: ExternalWork[], db: Db = getDb()): Promise<ExternalWork[]> {
  if (!found.length) return found;
  const rows = await db
    .select({ source: works.externalSource, externalId: works.externalId })
    .from(works)
    .where(inArray(works.externalId, found.map((w) => w.externalId)));
  const saved = new Set(rows.map((r) => `${r.source}:${r.externalId}`));
  const twins = await findTwins(found, db);
  return found.filter((w, i) => !saved.has(`${w.source}:${w.externalId}`) && !twins[i]);
}

/** Idempotent: saving a work that is already in the catalog refreshes its metadata and returns the same work. */
export async function saveExternalWork(input: unknown, actor: Actor, deps: Deps = {}): Promise<{ work: WorkView; created: boolean }> {
  if (!actor.userId) throw new LectaError("UNAUTHORIZED", "Saving a work requires signing in (or DEMO_MODE=true locally), or a personal MCP key.");
  const parsed = saveExternalSchema.safeParse(input);
  if (!parsed.success) throw new LectaError("VALIDATION_ERROR", zodMessage(parsed.error));
  const { source, externalId, medium, title } = parsed.data;
  const db = deps.db ?? getDb();

  const found = await fetchFromSource(deps.providers ?? defaultProviders(), source, externalId, medium, title);
  if (!found) throw new LectaError("WORK_NOT_FOUND", `${source} has no work with id "${externalId}"`);

  const same = and(eq(works.externalSource, source), eq(works.externalId, found.externalId));
  const [existing] = await db.select({ id: works.id }).from(works).where(same);
  if (existing) {
    await db.update(works).set({ ...columns(found), updatedAt: new Date() }).where(eq(works.id, existing.id));
    invalidateCatalogCache();
    return { work: await getWork(existing.id, db), created: false };
  }
  // already in the catalog by hand under another title: hand that work back instead of adding a second one
  const [twin] = await findTwins([found], db);
  if (twin) return { work: await getWork(twin, db), created: false };
  const id = newId("w");
  // two people saving the same work at once: the second insert is dropped and both get the first row
  await db.insert(works).values({ id, externalSource: source, externalId: found.externalId, ...columns(found) }).onConflictDoNothing();
  invalidateCatalogCache(); // now, not after the slow cover download below
  const [row] = await db.select({ id: works.id }).from(works).where(same);
  // a new work has no taste tags yet: infer a first set so it can be recommended (never fatal)
  if (row.id === id) {
    await refreshInferredTags([id], db).catch(() => 0);
    // cover colours for curation covers; a slow or closed image host just leaves them empty for the batch script
    const palette = found.artwork?.url ? await paletteFromUrl(found.artwork.url, { timeoutMs: 3000 }) : null;
    if (palette) {
      await db.update(works).set({ palette }).where(eq(works.id, id));
      invalidateCatalogCache();
    }
  }
  return { work: await getWork(row.id, db), created: row.id === id };
}

/**
 * Seeds the catalog with works already fetched from a source. Safe to repeat: existing works are refreshed.
 * Works the catalog already has by hand (see work-twins.ts) are skipped.
 */
export async function importExternalWorks(found: ExternalWork[], db: Db = getDb()): Promise<{ created: number; updated: number; skipped: number }> {
  const out = { created: 0, updated: 0, skipped: 0 };
  const twins = await findTwins(found, db);
  try {
    for (const [i, raw] of found.entries()) {
      if (twins[i]) { out.skipped++; continue; }
      const w = externalWorkSchema.parse(raw);
      const same = and(eq(works.externalSource, w.source), eq(works.externalId, w.externalId));
      const [existing] = await db.select({ id: works.id }).from(works).where(same);
      if (existing) {
        await db.update(works).set({ ...columns(w), updatedAt: new Date() }).where(eq(works.id, existing.id));
        out.updated++;
      } else {
        await db.insert(works).values({ id: newId("w"), externalSource: w.source, externalId: w.externalId, ...columns(w) });
        out.created++;
      }
    }
  } finally {
    invalidateCatalogCache(); // the works before a bad one are already saved
  }
  return out;
}

/**
 * Refetches works whose cached metadata has expired, oldest first. Run daily by scripts/refresh-works.ts.
 * A work the source no longer answers for is left as it is and counted as failed.
 * The refreshed works' inferred tags are recomputed, since their synopsis or genres may have changed.
 */
export async function refreshExpiredWorks(deps: Deps & { limit?: number } = {}): Promise<{ refreshed: number; failed: number }> {
  const db = deps.db ?? getDb();
  const now = (deps.now ?? (() => new Date()))();
  const due = await db
    .select()
    .from(works)
    .where(and(isNotNull(works.externalId), lte(works.metadataExpiresAt, now)))
    .orderBy(asc(works.metadataExpiresAt))
    .limit(deps.limit ?? 20);
  return refetch(db, due, deps, now);
}

/**
 * Refetches works of the given media that have no genres yet: those saved before genres were kept (TMDB films wait
 * 90 days for their cache to expire, MusicBrainz works never expire). Each is looked up by its own id, so no work is
 * added and none is left out, and their inferred tags are recomputed with the genres. Safe to repeat: a work its source
 * gives no genres stays empty and is simply asked again next time.
 */
export async function refreshMissingGenres(deps: Deps & { media: ExternalMedium[]; limit?: number }): Promise<{ refreshed: number; failed: number }> {
  const db = deps.db ?? getDb();
  const now = (deps.now ?? (() => new Date()))();
  const due = await db
    .select()
    .from(works)
    .where(and(isNotNull(works.externalId), inArray(works.medium, deps.media), or(sql`${works.genres} is null`, sql`jsonb_array_length(${works.genres}) = 0`)))
    .orderBy(asc(works.createdAt), asc(works.id))
    .limit(deps.limit ?? 20);
  return refetch(db, due, deps, now);
}

async function refetch(db: Db, due: (typeof works.$inferSelect)[], deps: Deps, now: Date): Promise<{ refreshed: number; failed: number }> {
  const out = { refreshed: 0, failed: 0 };
  const refreshed: string[] = [];
  for (const row of due) {
    const source = z.enum(EXTERNAL_SOURCES).safeParse(row.externalSource);
    try {
      const found = source.success ? await fetchFromSource(deps.providers ?? defaultProviders(), source.data, row.externalId!, row.medium, row.title) : null;
      if (!found) { out.failed++; continue; }
      await db.update(works).set({ ...columns(found), updatedAt: now }).where(eq(works.id, row.id));
      refreshed.push(row.id);
      out.refreshed++;
    } catch {
      out.failed++;
    }
  }
  if (refreshed.length) invalidateCatalogCache();
  await refreshInferredTags(refreshed, db).catch(() => 0);
  return out;
}
