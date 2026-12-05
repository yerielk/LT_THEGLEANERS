import { describe, it, expect, beforeEach } from "vitest";
import { and, eq } from "drizzle-orm";
import { freshDb, demo } from "./helpers";
import type { Db } from "../src/lib/db";
import { collectionItems, exhibitionItems, exhibitions, likes, works } from "../src/lib/schema";
import { stamp, type ExternalProvider, type ExternalWork } from "../src/lib/external/types";
import { importExternalWorks, saveExternalWork, withoutSaved } from "../src/lib/services/external-works";
import { createExhibition } from "../src/lib/services/exhibitions";
import { toggleLike, toggleSave } from "../src/lib/services/library";
import { isSameWork, mergeTwins, titleKeys } from "../src/lib/services/work-twins";

const NOW = new Date("2026-12-05T00:00:00.000Z");
// the seed has "Parasite" (원제 기생충, 2019) as w_film_parasite and "Aftersun" (2022) as w_film_aftersun
const PARASITE: ExternalWork = {
  ...stamp("TMDB", NOW), externalId: "movie:496243", medium: "FILM", title: "기생충", originalTitle: null, creator: "봉준호",
  releaseYear: 2019, synopsis: null, artwork: null, sourceUrl: null,
};
const AFTERSUN: ExternalWork = { ...PARASITE, externalId: "movie:965150", title: "애프터썬", originalTitle: "Aftersun", creator: "샬롯 웰스", releaseYear: 2022 };
const id = (w: { title: string; originalTitle?: string | null; releaseYear?: number | null; creator?: string; medium?: string }) =>
  ({ medium: "FILM", originalTitle: null, creator: "", releaseYear: null, ...w });

describe("telling the same work apart from a namesake", () => {
  it("matches on any shared title, then the year give or take one, or the creator when a year is missing", () => {
    const seed = id({ title: "Parasite", originalTitle: "기생충", releaseYear: 2019, creator: "Bong Joon-ho" });
    expect(isSameWork(seed, id({ title: "기생충", releaseYear: 2019 }))).toBe(true);
    expect(isSameWork(seed, id({ title: "기생충", releaseYear: 2020 }))).toBe(true);
    expect(isSameWork(seed, id({ title: "Parasite", releaseYear: 1982 }))).toBe(false);
    expect(isSameWork(seed, id({ title: "기생충", releaseYear: 2019, medium: "BOOK" }))).toBe(false);
    expect(isSameWork(seed, id({ title: "Okja", releaseYear: 2019 }))).toBe(false);
    expect(isSameWork(id({ title: "Blonde", creator: "Frank Ocean" }), id({ title: "Blonde", creator: "frank ocean", releaseYear: 2016 }))).toBe(true);
    expect(isSameWork(id({ title: "Blonde", creator: "Frank Ocean" }), id({ title: "Blonde", creator: "Someone Else", releaseYear: 2016 }))).toBe(false);
  });

  it("ignores edition marks, case and spacing in titles", () => {
    expect(titleKeys({ title: "In Rainbows (Deluxe Edition)", originalTitle: null })).toEqual(["inrainbows"]);
    expect(titleKeys({ title: "Lost in Translation", originalTitle: "lost in  translation" })).toEqual(["lostintranslation"]);
  });
});

describe("keeping hand-entered works from coming in twice", () => {
  let db: Db;
  beforeEach(async () => { db = await freshDb(); });
  const tmdb = { source: "TMDB" as const, media: ["FILM" as const], search: async () => [PARASITE, AFTERSUN], lookup: async (x: string) => [PARASITE, AFTERSUN].find((w) => w.externalId === x) ?? null } satisfies ExternalProvider;

  it("leaves them out of external search results", async () => {
    const other = { ...PARASITE, externalId: "movie:1", title: "살인의 추억", releaseYear: 2003 };
    expect((await withoutSaved([PARASITE, AFTERSUN, other], db)).map((w) => w.externalId)).toEqual(["movie:1"]);
  });

  it("hands back the catalog's own work when one is saved with +", async () => {
    const before = (await db.select().from(works)).length;
    const saved = await saveExternalWork({ source: "TMDB", externalId: "movie:965150", medium: "FILM" }, demo, { db, providers: [tmdb] });
    expect([saved.created, saved.work.id]).toEqual([false, "w_film_aftersun"]);
    expect((await db.select().from(works)).length).toBe(before);
  });

  it("skips them when seeding the catalog", async () => {
    expect(await importExternalWorks([PARASITE, { ...PARASITE, externalId: "movie:1", title: "살인의 추억", releaseYear: 2003 }], db)).toEqual({ created: 1, updated: 0, skipped: 1 });
  });
});

describe("merging duplicates saved before they were kept out", () => {
  let db: Db;
  let dupId: string;
  beforeEach(async () => {
    db = await freshDb();
    // as catalog:import used to do: the external row goes in beside the seed's Parasite
    dupId = "w_dup_parasite";
    await db.insert(works).values({ id: dupId, externalSource: "TMDB", externalId: PARASITE.externalId, medium: "FILM", title: "기생충", creator: "봉준호", releaseYear: 2019, metadataStatus: "VERIFIED" });
  });

  it("reports the pair and its references without writing on a dry run", async () => {
    await toggleLike({ targetType: "WORK", targetId: dupId }, demo, db);
    const pairs = await mergeTwins({}, db);
    expect(pairs).toEqual([{
      keep: { id: "w_film_parasite", title: "Parasite", medium: "FILM", releaseYear: 2019 },
      drop: { id: dupId, title: "기생충", source: "TMDB", externalId: "movie:496243", releaseYear: 2019 },
      refs: { rooms: 0, likes: 1, saves: 0, signals: 0 },
    }]);
    expect(await db.select().from(works).where(eq(works.id, dupId))).toHaveLength(1);
  });

  it("moves rooms, curation documents, likes and shelves to the hand-entered work, then deletes the duplicate", async () => {
    const both = await createExhibition({ title: "both", workIds: [dupId, "w_film_parasite"] }, demo, {}, db);
    const onlyDup = await createExhibition({ title: "dup only", workIds: [dupId, "w_film_aftersun"] }, demo, {}, db);
    const doc = (ids: string[]) => ({ title: "x", items: ids.map((i) => ({ id: i, title: i })) }) as never;
    await db.update(exhibitions).set({ curationData: doc([dupId, "w_film_parasite"]) }).where(eq(exhibitions.id, both.exhibition.id));
    await db.update(exhibitions).set({ curationData: doc([dupId, "w_film_aftersun"]) }).where(eq(exhibitions.id, onlyDup.exhibition.id));
    await toggleLike({ targetType: "WORK", targetId: dupId }, demo, db);
    await toggleLike({ targetType: "WORK", targetId: "w_film_parasite" }, demo, db);
    await toggleSave({ targetType: "WORK", targetId: dupId }, demo, db);

    const [pair] = await mergeTwins({ apply: true }, db);
    expect(pair.refs).toMatchObject({ rooms: 2, likes: 1, saves: 1 });

    expect(await db.select().from(works).where(eq(works.id, dupId))).toEqual([]);
    const roomWorks = async (exId: string) => (await db.select().from(exhibitionItems).where(eq(exhibitionItems.exhibitionId, exId))).map((r) => r.workId).sort();
    expect(await roomWorks(both.exhibition.id)).toEqual(["w_film_parasite"]);
    expect(await roomWorks(onlyDup.exhibition.id)).toEqual(["w_film_aftersun", "w_film_parasite"]);
    const docIds = async (exId: string) => (await db.select().from(exhibitions).where(eq(exhibitions.id, exId)))[0].curationData!.items.map((i) => i.id);
    expect(await docIds(both.exhibition.id)).toEqual(["w_film_parasite"]);
    expect(await docIds(onlyDup.exhibition.id)).toEqual(["w_film_parasite", "w_film_aftersun"]);
    expect((await db.select().from(likes).where(and(eq(likes.userId, demo.userId!), eq(likes.targetType, "WORK")))).map((l) => l.targetId)).toEqual(["w_film_parasite"]);
    expect((await db.select().from(collectionItems).where(eq(collectionItems.targetType, "WORK"))).map((c) => c.targetId)).toEqual(["w_film_parasite"]);
    expect(await mergeTwins({}, db)).toEqual([]);
  });
});
