import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { anon, demo, freshDb } from "./helpers";
import type { Db } from "../src/lib/db";
import { EDITORIAL_USER } from "../src/lib/data/catalog";
import { seedDatabase } from "../src/lib/data/seed";
import { curationWork } from "../src/lib/curation/view";
import type { CurationDocument } from "../src/lib/curation/document";
import { stamp, type ExternalWork } from "../src/lib/external/types";
import { catalogTextIndex, recommend } from "../src/lib/recommendation/engine";
import { exhibitions, user, works, workTags } from "../src/lib/schema";
import type { Actor } from "../src/lib/services/actor";
import { invalidateCatalogCache } from "../src/lib/services/catalog-cache";
import { completeCurationEdit, createCuration, deleteTemporaryCuration, saveCuration, setCurationVisibility } from "../src/lib/services/curation-editor";
import { addItem, deleteExhibition, listFeatured, updateExhibition } from "../src/lib/services/exhibitions";
import { importExternalWorks, refreshExpiredWorks, saveExternalWork } from "../src/lib/services/external-works";
import { backfillGenres } from "../src/lib/services/genre-backfill";
import { refreshInferredTags } from "../src/lib/services/inferred-tags";
import { extractPalettes } from "../src/lib/services/palettes";
import { updateProfile } from "../src/lib/services/profile";
import { createWorkRequest, resolveWorkRequest } from "../src/lib/services/work-requests";
import { mergeTwins } from "../src/lib/services/work-twins";
import { allWorks, getWork } from "../src/lib/services/works";

const NOW = new Date("2026-11-12T00:00:00.000Z");
const FILM = "w_film_aftersun";

let db: Db;
beforeEach(async () => { db = await freshDb(); });
// the cache outlives a test's database
afterEach(() => { vi.restoreAllMocks(); invalidateCatalogCache(); });

const external = (over: Partial<ExternalWork> = {}): ExternalWork => ({
  ...stamp("TMDB", NOW), externalId: "movie:1", medium: "FILM", title: "Cache film", originalTitle: null, creator: "someone", releaseYear: 2020,
  synopsis: "synopsis", artwork: null, sourceUrl: "https://src.example/a", ...over,
});
const tmdb = (found: ExternalWork) => ({ source: "TMDB" as const, media: ["FILM" as const], search: async () => [], lookup: async () => found });
const byId = async (id: string) => (await allWorks(db)).find((w) => w.id === id);
const titles = async () => (await allWorks(db)).map((w) => w.title);
/** Changes a row the way another process would: no service, so nothing here is told about it. */
const renameBehindTheCache = (title: string) => db.update(works).set({ title }).where(eq(works.id, FILM));

describe("catalog cache", () => {
  it("answers from memory for 60 seconds, then reads again", async () => {
    const start = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(start);
    await allWorks(db);
    await renameBehindTheCache("Renamed");
    clock.mockReturnValue(start + 59_999);
    expect((await byId(FILM))!.title).toBe("Aftersun");
    clock.mockReturnValue(start + 60_000);
    expect((await byId(FILM))!.title).toBe("Renamed");
  });

  it("shares one load between concurrent misses", async () => {
    const select = vi.spyOn(db, "select");
    const all = await Promise.all(Array.from({ length: 5 }, () => allWorks(db)));
    expect(select).toHaveBeenCalledTimes(2); // works and work_tags, once each
    expect(new Set(all).size).toBe(1);
  });

  it("reads again after an invalidation", async () => {
    await allWorks(db);
    await renameBehindTheCache("Renamed");
    invalidateCatalogCache();
    expect((await byId(FILM))!.title).toBe("Renamed");
  });

  it("does not keep a load that was already running when the catalog changed", async () => {
    const early = allWorks(db);
    invalidateCatalogCache();
    const late = allWorks(db);
    expect(await late).not.toBe(await early);
    expect(await allWorks(db)).toBe(await late);
  });

  it("does not keep a failed load", async () => {
    vi.spyOn(db, "select").mockImplementationOnce(() => { throw new Error("db down"); });
    await expect(allWorks(db)).rejects.toThrow("db down");
    expect((await allWorks(db)).length).toBeGreaterThan(0);
  });

  it("is one cache for every copy of the module, as Next bundles pages and route handlers apart", async () => {
    await allWorks(db);
    await renameBehindTheCache("Renamed");
    vi.resetModules();
    const copy = await import("../src/lib/services/catalog-cache");
    expect(copy.invalidateCatalogCache).not.toBe(invalidateCatalogCache);
    copy.invalidateCatalogCache();
    expect((await byId(FILM))!.title).toBe("Renamed");
  });
});

describe("every write to works or work_tags shows at once", () => {
  beforeEach(async () => { await allWorks(db); });

  it("saving an external work, new and again", async () => {
    const input = { source: "TMDB", externalId: "movie:1", medium: "FILM" };
    await saveExternalWork(input, demo, { db, providers: [tmdb(external())] });
    expect(await titles()).toContain("Cache film");
    await saveExternalWork(input, demo, { db, providers: [tmdb(external({ title: "Cache film II" }))] });
    expect(await titles()).toContain("Cache film II");
  });

  it("importing and refreshing external works", async () => {
    await importExternalWorks([external()], db);
    expect(await titles()).toContain("Cache film");
    const later = new Date("2027-04-01T00:00:00.000Z");
    await refreshExpiredWorks({ db, providers: [tmdb(external({ ...stamp("TMDB", later), title: "Refreshed" }))], now: () => later });
    expect(await titles()).toContain("Refreshed");
  });

  it("entering a requested work by hand", async () => {
    const { request } = await createWorkRequest({ medium: "TRACK", title: "밤양갱" }, demo, db);
    await resolveWorkRequest(request.id, { action: "create", work: { medium: "TRACK", title: "밤양갱", creator: "비비" } }, demo, db);
    expect(await titles()).toContain("밤양갱");
  });

  it("inferring tags, and only when they changed", async () => {
    await db.insert(works).values({ id: "w_untagged", medium: "BOOK", title: "x", creator: "y", synopsis: "grief", metadataStatus: "VERIFIED" });
    invalidateCatalogCache();
    expect((await byId("w_untagged"))!.tags).toEqual([]);
    await refreshInferredTags(["w_untagged"], db);
    expect((await byId("w_untagged"))!.tagKeys).toContain("grief");
    const kept = await allWorks(db);
    await refreshInferredTags(["w_untagged"], db); // an autosave recomputes the same tags
    expect(await allWorks(db)).toBe(kept);
  });

  it("merging a duplicate away", async () => {
    const [seed] = await db.select().from(works).where(eq(works.id, FILM));
    await db.insert(works).values({ ...seed, id: "w_dup", externalSource: "TMDB", externalId: "965150" });
    invalidateCatalogCache();
    expect(await byId("w_dup")).toBeDefined();
    await mergeTwins({ apply: true }, db);
    expect(await byId("w_dup")).toBeUndefined();
  });

  it("backfilling genres and palettes", async () => {
    await db.update(works).set({ genres: null }).where(eq(works.id, FILM));
    invalidateCatalogCache();
    expect((await byId(FILM))!.genres).toEqual([]);
    await backfillGenres(db, { available: false });
    expect((await byId(FILM))!.genres.length).toBeGreaterThan(0);
    await extractPalettes(1000, { db, sample: async () => [{ hex: "#112233", weight: 1 }], pauseMs: 0 });
    expect((await allWorks(db)).some((w) => w.palette?.[0].hex === "#112233")).toBe(true);
  });

  it("seeding", async () => {
    await db.delete(workTags).where(eq(workTags.workId, FILM));
    invalidateCatalogCache();
    expect((await byId(FILM))!.tags).toEqual([]);
    await seedDatabase(db);
    expect((await byId(FILM))!.tags.length).toBeGreaterThan(0);
  });
});

describe("public curations cache", () => {
  const editor: Actor = { userId: "u_cache_editor", kind: "user", label: "editor" };
  const featured = async (id: string, actor: Actor = anon) => (await listFeatured(actor, db)).find((e) => e.id === id);
  async function doc(): Promise<CurationDocument> {
    return { title: "캐시", subtitle: "", curator: "", intro: "소개", template: "the-spread", accentIndex: null, coverPage: null, card: null, page: null, typography: null,
      items: await Promise.all([FILM, "w_book_stoner"].map(async (id) => curationWork(await getWork(id, db)))) };
  }
  async function published() {
    const ex = await createCuration({ document: await doc(), requestId: "cache_published" }, editor, db);
    await listFeatured(anon, db); // so publishing has a cached list to replace
    await setCurationVisibility(ex.id, { visibility: "PUBLIC" }, editor, db);
    expect(await featured(ex.id)).toBeDefined();
    return ex;
  }
  beforeEach(async () => { await db.insert(user).values({ id: editor.userId!, name: "편집자", email: "cache@example.test" }); });

  it("loads once for concurrent callers and never carries one caller's isOwner to another", async () => {
    const select = vi.spyOn(db, "select");
    const editorial: Actor = { userId: EDITORIAL_USER.id, kind: "user", label: "Editorial" };
    const [mine, theirs] = await Promise.all([listFeatured(editorial, db), listFeatured(anon, db)]);
    const queries = select.mock.calls.length;
    const again = await listFeatured(demo, db);
    expect(select).toHaveBeenCalledTimes(queries);
    expect(queries).toBe(5); // exhibitions, items, works, work_tags, owners
    expect(mine.filter((e) => e.ownerId === EDITORIAL_USER.id).every((e) => e.isOwner)).toBe(true);
    expect(theirs.some((e) => e.isOwner)).toBe(false);
    expect(again.every((e) => e.isOwner === (e.ownerId === demo.userId))).toBe(true);
  });

  it("follows publishing, unpublishing and every edit", async () => {
    const ex = await published();
    const saved = await saveCuration(ex.id, { document: { ...(await doc()), title: "저장" }, expectedVersion: 1 }, editor, db);
    expect(await featured(ex.id)).toMatchObject({ title: "저장", isInProgress: true });
    await completeCurationEdit(ex.id, editor, db);
    expect((await featured(ex.id))!.isInProgress).toBe(false);
    await updateExhibition(ex.id, { title: "수정", expectedVersion: saved.version }, editor, db);
    expect((await featured(ex.id))!.title).toBe("수정");
    await addItem(ex.id, { workId: "w_album_blue" }, editor, db);
    expect((await featured(ex.id))!.items).toHaveLength(3);
    await setCurationVisibility(ex.id, { visibility: "UNLISTED" }, editor, db);
    expect(await featured(ex.id)).toBeUndefined();
  });

  it("drops deleted curations", async () => {
    const ex = await published();
    await deleteTemporaryCuration(ex.id, editor, db);
    expect(await featured(ex.id)).toBeUndefined();
    const again = await published();
    await deleteExhibition(again.id, editor, db);
    expect(await featured(again.id)).toBeUndefined();
  });

  it("follows the owner's name and the works inside", async () => {
    const ex = await published();
    await updateProfile({ name: "새 이름" }, editor, db);
    expect((await featured(ex.id))!.ownerName).toBe("새 이름");
    await renameBehindTheCache("Renamed");
    invalidateCatalogCache();
    expect((await featured(ex.id))!.items[0].work.title).toBe("Renamed");
  });

  it("stays cached while a draft is being saved", async () => {
    const ex = await createCuration({ document: await doc(), requestId: "cache_draft" }, editor, db);
    await listFeatured(anon, db);
    await db.update(exhibitions).set({ title: "behind the cache" }).where(eq(exhibitions.id, "ex_on_things_left_unsaid"));
    await saveCuration(ex.id, { document: await doc(), expectedVersion: 1 }, editor, db);
    expect((await featured("ex_on_things_left_unsaid"))!.title).not.toBe("behind the cache");
  });
});

describe("recommendations on the cached catalog", () => {
  it("computes the text index once per loaded catalog", async () => {
    const index = catalogTextIndex(await allWorks(db));
    expect(catalogTextIndex(await allWorks(db))).toBe(index);
    invalidateCatalogCache();
    expect(catalogTextIndex(await allWorks(db))).not.toBe(index);
  });

  it("accepts a seed another process added after the catalog was cached", async () => {
    await allWorks(db);
    await db.insert(works).values({ id: "w_elsewhere", medium: "BOOK", title: "Elsewhere", creator: "y", synopsis: "memory and grief", metadataStatus: "VERIFIED" });
    const r = await recommend({ seedWorkIds: ["w_elsewhere"], limit: 2 }, anon, db, { log: false });
    expect(r.seeds.map((s) => s.workId)).toEqual(["w_elsewhere"]);
    expect(r.recommendations).toHaveLength(2);
  });
});
