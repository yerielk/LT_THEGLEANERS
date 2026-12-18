import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { freshDb } from "./helpers";
import { tagsFromGenres } from "../src/lib/recommendation/genre-tags";
import { createTmdb } from "../src/lib/external/tmdb";
import { createMusicBrainz, genresOf } from "../src/lib/external/musicbrainz";
import { stamp, type ExternalWork } from "../src/lib/external/types";
import { importExternalWorks, refreshExpiredWorks, refreshMissingGenres } from "../src/lib/services/external-works";
import { refreshInferredTags } from "../src/lib/services/inferred-tags";
import { getWork, searchWorks } from "../src/lib/services/works";
import { works, workTags } from "../src/lib/schema";

const NOW = new Date("2026-12-05T00:00:00.000Z");
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const keys = (list: { key: string }[]) => list.map((t) => t.key).sort();

function work(over: Partial<ExternalWork> & Pick<ExternalWork, "source" | "externalId" | "medium">): ExternalWork {
  return { ...stamp(over.source, NOW), title: `t ${over.externalId}`, originalTitle: null, creator: "", releaseYear: 2020, synopsis: null, artwork: null, sourceUrl: null, ...over };
}

describe("genre labels as taste evidence", () => {
  it("maps genres that say something about taste, whatever the source's spelling", () => {
    expect(keys(tagsFromGenres(["Drama", "Romance"]))).toEqual(["love", "nuanced_characters", "tender"]);
    expect(keys(tagsFromGenres(["indie folk"]))).toEqual(["intimate", "tender"]);
    expect(keys(tagsFromGenres(["post-rock"]))).toEqual(["atmosphere", "slow_burn"]);
    expect(keys(tagsFromGenres(["서양음악(클래식)"]))).toEqual(["contemplative", "sonic_texture"]);
    expect(keys(tagsFromGenres(["War & Politics"]))).toEqual(["grief", "history", "war"]);
    expect(tagsFromGenres(["Drama"])[0]).toEqual({ key: "nuanced_characters", genre: "Drama" });
  });

  it("gives nothing for genres that say nothing about taste, or that a whole medium shares", () => {
    expect(tagsFromGenres(["Action", "rock", "hip hop", "전시/미술", "", null, undefined])).toEqual([]);
  });

  it("takes MusicBrainz genres over free-form tags, and drops tags nobody seconded", () => {
    expect(genresOf({ genres: [{ name: "Shoegaze", count: 1 }], tags: [{ name: "seen live", count: 9 }] })).toEqual(["shoegaze"]);
    expect(genresOf({ tags: [{ name: "dream pop", count: 3 }, { name: "my favourites", count: 1 }, { name: "indie", count: 5 }] })).toEqual(["indie", "dream pop"]);
    expect(genresOf({ tags: [{ name: "folk", count: 1 }] })).toEqual(["folk"]);
    expect(genresOf({})).toEqual([]);
  });

  it("names TMDB genres in English from search ids and from a lookup's genre list", async () => {
    const tmdb = (body: unknown) => createTmdb({ fetch: (async () => json(body)) as typeof fetch, env: { TMDB_API_KEY: "k" }, now: () => NOW });
    const [found] = await tmdb({ results: [{ id: 1, title: "x", genre_ids: [18, 10749, 999] }] }).search({ q: "x", medium: "FILM" });
    expect(found.genres).toEqual(["Drama", "Romance"]);
    const looked = await tmdb({ id: 1, title: "x", genres: [{ id: 27, name: "공포" }] }).lookup("movie:1", "FILM");
    expect(looked?.genres).toEqual(["Horror"]);
  });

  it("reads MusicBrainz tags from the batched year lookup of the album ranking", async () => {
    const id = "9ad6d1a2-7495-4d0c-9aad-de058bfb1493";
    let t = 0;
    const mb = createMusicBrainz({
      now: () => t, sleep: async (ms) => { t += ms; }, userAgent: "Lecta/test ( test )",
      fetch: (async (url: string) => url.includes("listenbrainz")
        ? json({ payload: { release_groups: [{ release_group_mbid: id, release_group_name: "Loveless", artist_name: "my bloody valentine" }] } })
        : json({ "release-groups": [{ id, title: "Loveless", "first-release-date": "1991-11-04", tags: [{ name: "shoegaze", count: 12 }, { name: "dream pop", count: 4 }] }] })) as typeof fetch,
    });
    expect((await mb.popular!(1))[0]).toMatchObject({ title: "Loveless", releaseYear: 1991, genres: ["shoegaze", "dream pop"] });
  });

  it("tags an album that has nothing but its genres, and a performance saved before genres were kept", async () => {
    const db = await freshDb();
    await importExternalWorks([
      work({ source: "MUSICBRAINZ", externalId: "11111111-2222-3333-4444-555555555555", medium: "ALBUM", genres: ["dream pop"] }),
      work({ source: "KOPIS", externalId: "PF1", medium: "PERFORMANCE", event: { venue: null, startDate: null, endDate: null, genre: "연극", workTitle: null } }),
    ], db);
    const [album] = await db.select().from(works).where(eq(works.externalId, "11111111-2222-3333-4444-555555555555"));
    const [play] = await db.select().from(works).where(eq(works.externalId, "PF1"));
    expect(album.genres).toEqual(["dream pop"]);
    expect(play.genres).toBeNull();

    expect(await refreshInferredTags([album.id, play.id], db)).toBe(2);
    const tagsOf = async (id: string) => db.select().from(workTags).where(eq(workTags.workId, id));
    const albumTags = await tagsOf(album.id);
    expect(keys(albumTags.map((t) => ({ key: t.tagKey })))).toEqual(["dreamy", "sonic_texture"]);
    expect(albumTags[0]).toMatchObject({ provenance: "EXTERNAL", reviewed: false, weight: 0.3, evidenceText: "inferred, genre: dream pop" });
    expect((await tagsOf(play.id)).map((t) => t.tagKey)).toEqual(["nuanced_characters"]);
  });

  it("recomputes a work's inferred tags when its expired metadata is refetched", async () => {
    const db = await freshDb();
    const film = work({ source: "TMDB", externalId: "movie:7", medium: "FILM" });
    await importExternalWorks([film], db);
    const fresh = { ...film, ...stamp("TMDB", new Date("2027-04-01T00:00:00.000Z")), genres: ["Horror"] };
    const tmdb = { source: "TMDB" as const, media: ["FILM" as const], search: async () => [], lookup: async () => fresh };

    expect(await refreshExpiredWorks({ db, providers: [tmdb], now: () => new Date("2027-04-01T00:00:00.000Z") })).toEqual({ refreshed: 1, failed: 0 });
    const [row] = await db.select().from(works).where(eq(works.externalId, "movie:7"));
    expect((await db.select().from(workTags).where(eq(workTags.workId, row.id))).map((t) => t.tagKey)).toEqual(["dark", "unsettling"]);
  });
});

describe("refetching works saved before genres were kept", () => {
  it("looks up only works of the asked media with no genres, before their cache expires, and retags them", async () => {
    const db = await freshDb();
    const old = work({ source: "TMDB", externalId: "movie:21", medium: "FILM" });
    const kept = work({ source: "TMDB", externalId: "movie:22", medium: "FILM", genres: ["Comedy"] });
    const album = work({ source: "MUSICBRAINZ", externalId: "aaaaaaaa-2222-3333-4444-555555555555", medium: "ALBUM" });
    await importExternalWorks([old, kept, album], db);
    const asked: string[] = [];
    const tmdb = { source: "TMDB" as const, media: ["FILM" as const], search: async () => [], lookup: async (id: string) => { asked.push(id); return { ...old, genres: ["Horror"] }; } };

    // the film's cache is fresh (NOW), the album is not asked for
    expect(await refreshMissingGenres({ db, providers: [tmdb], media: ["FILM"], limit: 10, now: () => NOW })).toEqual({ refreshed: 1, failed: 0 });
    expect(asked).toEqual(["movie:21"]);
    const [row] = await db.select().from(works).where(eq(works.externalId, "movie:21"));
    expect(row.genres).toEqual(["Horror"]);
    expect((await db.select().from(workTags).where(eq(workTags.workId, row.id))).map((t) => t.tagKey).sort()).toEqual(["dark", "unsettling"]);
    // nothing left to ask
    expect(await refreshMissingGenres({ db, providers: [tmdb], media: ["FILM"], limit: 10, now: () => NOW })).toEqual({ refreshed: 0, failed: 0 });
  });

  it("counts a work its source no longer answers for and leaves it to the next run", async () => {
    const db = await freshDb();
    await importExternalWorks([work({ source: "TMDB", externalId: "movie:31", medium: "FILM" })], db);
    const tmdb = { source: "TMDB" as const, media: ["FILM" as const], search: async () => [], lookup: async () => null };
    expect(await refreshMissingGenres({ db, providers: [tmdb], media: ["FILM"], now: () => NOW })).toEqual({ refreshed: 0, failed: 1 });
  });
});

describe("genres as facts on the work", () => {
  it("shows a work's genres once each, falls back to the event's genre, and finds works by genre", async () => {
    const db = await freshDb();
    await importExternalWorks([
      work({ source: "TMDB", externalId: "movie:9", medium: "FILM", title: "Arrival", genres: ["Action", "Science Fiction", "action"] }),
      work({ source: "KOPIS", externalId: "PF2", medium: "PERFORMANCE", event: { venue: null, startDate: null, endDate: null, genre: "연극", workTitle: null } }),
    ], db);
    const [film] = await db.select().from(works).where(eq(works.externalId, "movie:9"));
    const [play] = await db.select().from(works).where(eq(works.externalId, "PF2"));
    expect((await getWork(film.id, db)).genres).toEqual(["Action", "Science Fiction"]);
    expect((await getWork(play.id, db)).genres).toEqual(["연극"]);
    expect((await searchWorks({ q: "action" }, db)).works.map((w) => w.id)).toContain(film.id);
  });
});
