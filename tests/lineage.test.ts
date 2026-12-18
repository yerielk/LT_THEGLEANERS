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
    expect(fromSeries[0].text).toBe("「Pachinko」(시리즈)의 원작 책");
    const fromBook = await getLineage(["w_book_pachinko"], db);
    expect(fromBook[0]).toMatchObject({ workId: "w_series_pachinko", kind: "adaptation", relationLabel: "각색", text: "「Pachinko」(책)을 각색한 시리즈" });
  });
  it("calls a BASED_ON link between two works of one medium a derivative, not an adaptation", async () => {
    await replaceWikidataLinks([{ fromWorkId: "w_series_better_call_saul", toWorkId: "w_series_breaking_bad", relation: "BASED_ON", sourceProperty: "P144", confidence: 0.9 }], db);
    const [spinoff] = await getLineage(["w_series_breaking_bad"], db);
    expect(spinoff).toMatchObject({ workId: "w_series_better_call_saul", kind: "derivative", relationLabel: "파생작", text: "「Breaking Bad」(시리즈)에서 파생된 시리즈" });
    const [source] = await getLineage(["w_series_better_call_saul"], db);
    expect(source).toMatchObject({ workId: "w_series_breaking_bad", kind: "original", text: "「Better Call Saul」(시리즈)의 원작 시리즈" });
  });
  it("finds sibling adaptations through a shared original", async () => {
    const items = await getLineage(["w_series_normal_people"], db);
    const sibling = items.find((x) => x.kind === "sibling_adaptation");
    expect(sibling).toMatchObject({ workId: "w_film_little_women", viaWorkId: "w_series_normal_people", confidence: 0.8 });
    expect(sibling!.text).toBe("「Normal People」과 원작 「Normal People」을 나눈 영화");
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
  it("recommend() ranks a linked work first, with the link as its first reason, and lists the lineage apart", async () => {
    const r = await recommend({ seedWorkIds: ["w_series_pachinko", "w_film_burning"], limit: 3 }, anon, db, { log: false });
    expect(r.lineage.map((x) => x.workId)).toEqual(["w_book_pachinko"]);
    const [first] = r.recommendations;
    expect(first.workId).toBe("w_book_pachinko");
    expect(first.reasons[0]).toMatchObject({ type: "lineage", evidenceWorkId: "w_series_pachinko", text: "「Pachinko」(시리즈)의 원작 책" });
    expect(first.scoreBreakdown.lineage).toBe(1);
    expect(first.confidenceLabel).toBe("editorially_matched");
    // a medium filter still applies: no book among films
    const films = await recommend({ seedWorkIds: ["w_series_pachinko"], targetMedium: "FILM", limit: 3 }, anon, db, { log: false });
    expect(films.recommendations.map((x) => x.workId)).not.toContain("w_book_pachinko");
    // an explicit exclusion wins over the link
    const ex = await recommend({ seedWorkIds: ["w_series_pachinko"], excludedWorkIds: ["w_book_pachinko"], limit: 3 }, anon, db, { log: false });
    expect(ex.recommendations.map((x) => x.workId)).not.toContain("w_book_pachinko");
    expect(ex.lineage).toEqual([]);
  });
  it("recommend() reports the same version as modelVersion and algorithmVersion", async () => {
    const r = await recommend({ seedWorkIds: ["w_series_pachinko"], limit: 1 }, anon, db, { log: false });
    expect(r.modelVersion).toBe(r.algorithmVersion);
    expect(r.modelVersion).toBe("coldstart-v2");
  });
});
