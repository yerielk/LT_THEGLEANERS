import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createWikidataClient, externalIdProperty, linksFromEntities, pickCandidate, MEDIUM_CLASSES, type WikidataEntity } from "../src/lib/external/wikidata";

const dir = path.resolve(__dirname, "fixtures/wikidata");
const load = (f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
const entityFixtures: Record<string, unknown> = { ...load("entities-works.json").entities, ...load("entities-creators.json").entities };

/** Serves the recorded Wikidata answers by URL and body, and refuses anything else. */
const requests: string[] = [];
const fakeFetch = (async (url: string, init?: RequestInit) => {
  const u = new URL(url);
  const body = typeof init?.body === "string" ? init.body : "";
  requests.push(`${init?.method ?? "GET"} ${u.hostname}${u.pathname}`);
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
  if (u.hostname === "query.wikidata.org" && init?.method === "POST" && new URLSearchParams(body).get("query")?.includes("wdt:P4983")) {
    return json(load("sparql-p4983.json"));
  }
  if (u.hostname === "www.wikidata.org" && u.searchParams.get("action") === "wbsearchentities" && u.searchParams.get("language") === "en") {
    const q = u.searchParams.get("search");
    if (q === "Normal People") return json(load("search-normal-people-en.json"));
    if (q === "Pachinko") return json(load("search-pachinko-en.json"));
  }
  if (u.hostname === "www.wikidata.org" && u.searchParams.get("action") === "wbgetentities") {
    const ids = (u.searchParams.get("ids") ?? "").split("|");
    if (ids.every((id) => id in entityFixtures)) return json({ entities: Object.fromEntries(ids.map((id) => [id, entityFixtures[id]])) });
  }
  throw new Error(`unexpected request ${init?.method ?? "GET"} ${url} ${body}`);
}) as typeof fetch;

const client = () => createWikidataClient({ fetch: fakeFetch, minIntervalMs: 0 });

describe("wikidata client", () => {
  it("maps external ids to properties", () => {
    expect(externalIdProperty({ externalSource: "TMDB", externalId: "tv:110382", medium: "SERIES" })).toEqual({ property: "P4983", values: ["110382"] });
    expect(externalIdProperty({ externalSource: "TMDB", externalId: "movie:496243", medium: "FILM" })).toEqual({ property: "P4947", values: ["496243"] });
    // the Kakao ISBN-13 comes bare: the hyphenated form cannot be derived without the registrant range table, so the query matches with hyphens stripped
    expect(externalIdProperty({ externalSource: "KAKAO_BOOK", externalId: "9781455563937", medium: "BOOK" })!.values).toContain("9781455563937");
    expect(externalIdProperty({ externalSource: "MUSICBRAINZ", externalId: "abc", medium: "TRACK" })).toEqual({ property: "P4404", values: ["abc"] });
    expect(externalIdProperty({ externalSource: "MUSICBRAINZ", externalId: "abc", medium: "ALBUM" })).toEqual({ property: "P436", values: ["abc"] });
    expect(externalIdProperty({ externalSource: "Lecta editorial", externalId: null, medium: "FILM" })).toBeNull();
  });

  it("resolves by external id through SPARQL (fixture)", async () => {
    const m = await client().resolveByExternalIds([{ key: "a", property: "P4983", values: ["110382"] }, { key: "b", property: "P4983", values: ["89905"] }]);
    expect(m.get("a")).toBe("Q105773177");
    expect(m.get("b")).toBe("Q81672757");
  });

  it("reads entities with year fallback and creator labels", async () => {
    const e = await client().getEntities(["Q81672757", "Q55360383"]);
    const series = e.get("Q81672757")!;
    expect(series).toMatchObject({ instanceOf: ["Q5398426"], year: 2020, basedOn: ["Q55360383"] });
    expect(series.creators).toEqual(expect.arrayContaining(["Lenny Abrahamson", "Hettie MacDonald", "Sally Rooney"]));
    expect(series.labels.ko).toBe("노멀 피플");
    expect(e.get("Q55360383")).toMatchObject({ year: 2018, derivativeWorks: ["Q81672757"] });
    const web = (await client().getEntities(["Q105773177"])).get("Q105773177")!;
    expect(web.year).toBe(2022); // P580, the item has no P577
    expect(MEDIUM_CLASSES.SERIES).toContain(web.instanceOf[0]); // web series
  });

  it("searches candidates", async () => {
    expect(await client().searchCandidates("Normal People", "en")).toEqual(expect.arrayContaining(["Q55360383", "Q81672757"]));
  });

  it("rejects a same-title candidate of another medium", async () => {
    const e = await client().getEntities(["Q55360383", "Q81672757"]);
    const novel = e.get("Q55360383")!, series = e.get("Q81672757")!;
    expect(pickCandidate({ medium: "SERIES", title: "Normal People", originalTitle: null, creator: "Lenny Abrahamson, Hettie Macdonald (directors)", releaseYear: 2020 }, [novel, series]))
      .toEqual({ qid: "Q81672757", confidence: 0.9 });
    expect(pickCandidate({ medium: "BOOK", title: "Normal People", originalTitle: null, creator: "Sally Rooney", releaseYear: 2018 }, [series])).toBeNull();
    expect(pickCandidate({ medium: "BOOK", title: "Normal People", originalTitle: null, creator: "Sally Rooney", releaseYear: 2018 }, [novel, series])).toEqual({ qid: "Q55360383", confidence: 0.9 });
  });

  it("scores year only, creator only, and refuses a year more than one apart", () => {
    const base: WikidataEntity = { id: "Q1", labels: { en: "x" }, instanceOf: ["Q11424"], year: 2019, creators: ["Bong Joon-ho"], basedOn: [], derivativeWorks: [], soundtracks: [] };
    const w = { medium: "FILM" as const, title: "x", originalTitle: null, creator: "someone else", releaseYear: 2019 };
    expect(pickCandidate(w, [base])).toEqual({ qid: "Q1", confidence: 0.75 });
    expect(pickCandidate({ ...w, creator: "Bong Joon-ho", releaseYear: null }, [base])).toEqual({ qid: "Q1", confidence: 0.6 });
    expect(pickCandidate({ ...w, releaseYear: 2015 }, [base])).toBeNull();
    expect(pickCandidate({ ...w, releaseYear: null }, [base])).toBeNull(); // neither year nor creator: nothing to confirm
  });

  it("builds BASED_ON links only when both ends are resolved works, once per pair", async () => {
    const entities = await client().getEntities(["Q105773177", "Q55641363", "Q81672757"]);
    const resolved = new Map([
      ["w_series_pachinko", { qid: "Q105773177", confidence: 0.9 }],
      ["w_book_pachinko", { qid: "Q55641363", confidence: 1 }],
      ["w_series_normal_people", { qid: "Q81672757", confidence: 0.9 }], // its novel is not one of our works
    ]);
    expect(linksFromEntities(resolved, entities)).toEqual([
      { fromWorkId: "w_series_pachinko", toWorkId: "w_book_pachinko", relation: "BASED_ON", sourceProperty: "P144", confidence: 0.9 },
    ]);
  });

  it("throttles to one request per interval and never hits the network", async () => {
    const stamps: number[] = [];
    const c = createWikidataClient({ minIntervalMs: 60, fetch: (async (...a: Parameters<typeof fetch>) => { stamps.push(Date.now()); return fakeFetch(...a); }) as typeof fetch });
    await Promise.all([c.searchCandidates("Pachinko", "en"), c.searchCandidates("Normal People", "en"), c.getEntities(["Q55641363"])]);
    expect(stamps.length).toBeGreaterThanOrEqual(4); // two searches, entities, creator labels
    for (let i = 1; i < stamps.length; i++) expect(stamps[i] - stamps[i - 1]).toBeGreaterThanOrEqual(55);
    await expect(createWikidataClient({ fetch: fakeFetch, minIntervalMs: 0 }).searchCandidates("Unrecorded", "en")).rejects.toThrow();
  });
});
