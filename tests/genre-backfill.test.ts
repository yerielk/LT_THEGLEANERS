import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { freshDb } from "./helpers";
import type { Db } from "../src/lib/db";
import { works } from "../src/lib/schema";
import { SEED_WORKS } from "../src/lib/data/catalog";
import { SEED_GENRES } from "../src/lib/data/seed-genres";
import { stamp, type ExternalWork } from "../src/lib/external/types";
import { importExternalWorks } from "../src/lib/services/external-works";
import { backfillGenres, type BookClassifier } from "../src/lib/services/genre-backfill";

const NOW = new Date("2026-11-12T00:00:00.000Z");

function kakaoBook(isbn: string, over: Partial<ExternalWork> = {}): ExternalWork {
  return { ...stamp("KAKAO_BOOK", NOW), externalId: isbn, medium: "BOOK", title: `book ${isbn}`, originalTitle: null, creator: "someone", releaseYear: 2020, synopsis: "s", artwork: null, sourceUrl: null, ...over };
}
const isbnOf = (n: number) => `97800000${String(n).padStart(5, "0")}`;

/** A classifier that knows some ISBNs (by title), fails on batches holding a poisoned one, and records its batches. */
function fakeClassifier(known: Record<string, string[]>, poisoned: string[] = []) {
  const batches: string[][] = [];
  const classify: BookClassifier = async (books) => {
    batches.push(books.map((b) => b.title));
    if (books.some((b) => poisoned.includes(b.title.replace("book ", "")))) throw new Error("rate limited");
    return new Map(books.flatMap((b) => (known[b.title.replace("book ", "")] ? [[b.id, known[b.title.replace("book ", "")]] as [string, string[]]] : [])));
  };
  return { classify, batches };
}

describe("genres of Kakao books", () => {
  let db: Db;
  beforeEach(async () => { db = await freshDb(); });
  const genresOf = async (isbn: string) => (await db.select({ genres: works.genres }).from(works).where(eq(works.externalId, isbn)))[0]?.genres;

  it("keeps stored genres when the book is refreshed from a source that has none", async () => {
    await importExternalWorks([kakaoBook("9780000000001")], db);
    await db.update(works).set({ genres: ["소설"] }).where(eq(works.externalId, "9780000000001"));
    await importExternalWorks([kakaoBook("9780000000001", { title: "renamed" })], db);
    const [row] = await db.select().from(works).where(eq(works.externalId, "9780000000001"));
    expect(row).toMatchObject({ title: "renamed", genres: ["소설"] });
  });

  it("stores NULL genres on insert when the source has none, and the source's own genres when it has some", async () => {
    await importExternalWorks([kakaoBook("9780000000002"), kakaoBook("9780000000003", { genres: ["Drama"] })], db);
    expect(await genresOf("9780000000002")).toBeNull();
    expect(await genresOf("9780000000003")).toEqual(["Drama"]);
  });
});

describe("backfillGenres", () => {
  let db: Db;
  const seedId = SEED_WORKS[0].id;
  const original = SEED_GENRES[seedId];
  beforeEach(async () => {
    db = await freshDb();
    // the seed may already carry genres for this work: start from a work that has none
    await db.update(works).set({ genres: null }).where(eq(works.id, seedId));
    SEED_GENRES[seedId] = ["소설"];
  });
  afterEach(() => { if (original) SEED_GENRES[seedId] = original; else delete SEED_GENRES[seedId]; });

  const genresById = async (id: string) => (await db.select({ genres: works.genres }).from(works).where(eq(works.id, id)))[0].genres;
  const genresOfIsbn = async (isbn: string) => (await db.select({ genres: works.genres }).from(works).where(eq(works.externalId, isbn)))[0].genres;

  it("fills seed works from SEED_GENRES and books from the classifier, counting classified, empty and failed batches", async () => {
    await importExternalWorks([kakaoBook("9780000000010"), kakaoBook("9780000000011"), kakaoBook("9780000000012", { genres: ["Existing"] })], db);
    const { classify, batches } = fakeClassifier({ "9780000000010": ["소설", "SF"] });

    const result = await backfillGenres(db, { classify });
    expect(result).toEqual({ seed: { updated: 1 }, books: { skipped: false, classified: 1, empty: 1, failedBatches: 0 } });
    expect(batches.flat().sort()).toEqual(["book 9780000000010", "book 9780000000011"]); // the book with genres and the seed work are not sent
    expect(await genresById(seedId)).toEqual(["소설"]);
    expect(await genresOfIsbn("9780000000010")).toEqual(["소설", "SF"]);
    expect(await genresOfIsbn("9780000000012")).toEqual(["Existing"]);

    // idempotent: only the book the model left empty is asked about again
    const again = fakeClassifier({});
    expect(await backfillGenres(db, { classify: again.classify })).toEqual({ seed: { updated: 0 }, books: { skipped: false, classified: 0, empty: 1, failedBatches: 0 } });
  });

  it("sends 50 books per batch, counts a failed batch, logs its first error, and keeps going", async () => {
    // createdAt orders the books, so the poisoned one sits in the second batch of three
    const list = Array.from({ length: 120 }, (_, i) => kakaoBook(isbnOf(i)));
    await importExternalWorks(list, db);
    const known = Object.fromEntries(list.map((b) => [b.externalId, ["에세이"]]));
    const { classify, batches } = fakeClassifier(known, [isbnOf(60)]);
    const logs: string[] = [];

    const r = await backfillGenres(db, { classify, log: (m) => logs.push(m) });
    expect(batches.map((b) => b.length).sort()).toEqual([20, 50, 50]);
    expect(r.books).toMatchObject({ skipped: false, failedBatches: 1, classified: 70, empty: 0 });
    expect(logs.some((m) => m.includes("rate limited"))).toBe(true);
    // the failed batch stays empty, so the next run retries it
    expect(await genresOfIsbn(isbnOf(60))).toBeNull();
  });

  it("writes nothing on a dry run and honours the limit", async () => {
    await importExternalWorks([kakaoBook("9780000000020"), kakaoBook("9780000000021")], db);
    const known = { "9780000000020": ["시"], "9780000000021": ["시"] };

    const dry = await backfillGenres(db, { classify: fakeClassifier(known).classify, dryRun: true });
    expect(dry).toEqual({ seed: { updated: 1 }, books: { skipped: false, classified: 2, empty: 0, failedBatches: 0 } });
    expect(await genresById(seedId)).toBeNull();
    expect(await genresOfIsbn("9780000000020")).toBeNull();

    const limited = fakeClassifier(known);
    await backfillGenres(db, { classify: limited.classify, limit: 1 });
    expect(limited.batches.flat()).toHaveLength(1);
  });

  it("skips books, but still fills seed works, when there is no API key", async () => {
    await importExternalWorks([kakaoBook("9780000000030")], db);
    const { classify, batches } = fakeClassifier({ "9780000000030": ["시"] });
    const logs: string[] = [];
    const r = await backfillGenres(db, { classify, available: false, log: (m) => logs.push(m) });
    expect(r).toEqual({ seed: { updated: 1 }, books: { skipped: true, classified: 0, empty: 0, failedBatches: 0 } });
    expect(batches).toEqual([]);
    expect(logs.some((m) => m.includes("ANTHROPIC_API_KEY"))).toBe(true);
  });
});
