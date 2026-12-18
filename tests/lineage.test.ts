import { describe, it, expect, beforeEach } from "vitest";
import { freshDb, anon } from "./helpers";
import type { Db } from "../src/lib/db";
import { getLineage, replaceWikidataLinks } from "../src/lib/services/lineage";
import { recommend } from "../src/lib/recommendation/engine";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
  await replaceWikidataLinks([
    { fromWorkId: "w_series_pachinko", toWorkId: "w_book_pachinko", relation: "BASED_ON", sourceProperty: "P144", confidence: 1 },
    { fromWorkId: "w_series_normal_people", toWorkId: "w_book_normal_people", relation: "BASED_ON", sourceProperty: "P144", confidence: 1 },
    { fromWorkId: "w_film_little_women", toWorkId: "w_book_normal_people", relation: "BASED_ON", sourceProperty: "P4969", confidence: 0.8 }, // fake sibling for the test
  ], db);
});

describe("lineage", () => {
  it("reads the original from an adaptation and the adaptation from the original", async () => {
    const fromSeries = await getLineage(["w_series_pachinko"], db);
    expect(fromSeries.map((x) => [x.workId, x.kind])).toEqual([["w_book_pachinko", "original"]]);
    expect(fromSeries[0].text).toBe("「Pachinko」(시리즈)의 원작");
    const fromBook = await getLineage(["w_book_pachinko"], db);
    expect(fromBook[0]).toMatchObject({ workId: "w_series_pachinko", kind: "adaptation", relationLabel: "각색" });
  });
  it("finds sibling adaptations through a shared original", async () => {
    const items = await getLineage(["w_series_normal_people"], db);
    const sibling = items.find((x) => x.kind === "sibling_adaptation");
    expect(sibling).toMatchObject({ workId: "w_film_little_women", viaWorkId: "w_series_normal_people", confidence: 0.8 });
    expect(sibling!.text).toContain("원작 「Normal People」");
  });
  it("excludes the seeds and explicit exclusions and respects the limit", async () => {
    const items = await getLineage(["w_series_normal_people", "w_book_normal_people"], db, { exclude: ["w_film_little_women"], limit: 5 });
    expect(items).toEqual([]);
  });
  it("replaceWikidataLinks removes links no longer listed", async () => {
    const r = await replaceWikidataLinks([{ fromWorkId: "w_series_pachinko", toWorkId: "w_book_pachinko", relation: "BASED_ON", sourceProperty: "P144", confidence: 0.9 }], db);
    expect(r).toEqual({ inserted: 0, updated: 1, removed: 2 });
    expect(await getLineage(["w_book_normal_people"], db)).toEqual([]);
  });
  it("recommend() returns lineage apart from the ranked list", async () => {
    const r = await recommend({ seedWorkIds: ["w_series_pachinko", "w_film_burning"], limit: 3 }, anon, db, { log: false });
    expect(r.lineage.map((x) => x.workId)).toEqual(["w_book_pachinko"]);
    expect(r.recommendations.map((x) => x.workId)).not.toContain("w_book_pachinko");
  });
});
