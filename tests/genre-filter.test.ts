import { describe, it, expect } from "vitest";
import { freshDb } from "./helpers";
import { GENRES, GENRE_BY_KEY, genreKeysOf, genresFor } from "../src/lib/genres";
import { stamp, type ExternalWork } from "../src/lib/external/types";
import { importExternalWorks } from "../src/lib/services/external-works";
import { searchWorks } from "../src/lib/services/works";
import { worksQuerySchema } from "../src/lib/validators";

const NOW = new Date("2026-12-05T00:00:00.000Z");
const sorted = (keys: string[]) => [...keys].sort();

function work(over: Partial<ExternalWork> & Pick<ExternalWork, "source" | "externalId" | "medium">): ExternalWork {
  return { ...stamp(over.source, NOW), title: `t ${over.externalId}`, originalTitle: null, creator: "", releaseYear: 2020, synopsis: null, artwork: null, sourceUrl: null, ...over };
}

describe("genreKeysOf", () => {
  it("reads TMDB names", () => {
    expect(genreKeysOf("FILM", ["Comedy"])).toEqual(["comedy"]);
    expect(sorted(genreKeysOf("SERIES", ["Action & Adventure"]))).toEqual(["action", "adventure"]);
    expect(sorted(genreKeysOf("SERIES", ["Sci-Fi & Fantasy"]))).toEqual(["fantasy", "sf"]);
    expect(sorted(genreKeysOf("SERIES", ["War & Politics"]))).toEqual(["war"]);
    expect(genreKeysOf("FILM", ["TV Movie"])).toEqual([]);
  });

  it("reads the Korean names Claude shelves books under, and adds 비문학 to non-fiction", () => {
    expect(genreKeysOf("BOOK", ["소설", "미스터리"])).toEqual(["novel", "mystery"]);
    expect(genreKeysOf("BOOK", ["인문"])).toEqual(["nonfiction", "humanities"]);
    expect(genreKeysOf("BOOK", ["에세이"])).toEqual(["nonfiction", "essay"]);
    expect(genreKeysOf("BOOK", ["어린이 / 청소년"])).toEqual(["young_readers"]);
    // other sources' spellings mean nothing for books
    expect(genreKeysOf("BOOK", ["Fiction", "국내도서>소설/시/희곡>한국소설"])).toEqual([]);
  });

  it("reads MusicBrainz labels as whole words", () => {
    expect(sorted(genreKeysOf("ALBUM", ["indie rock"]))).toEqual(["indie", "rock"]);
    expect(genreKeysOf("ALBUM", ["trip hop"])).not.toContain("hiphop");
    expect(genreKeysOf("TRACK", ["k-pop"])).toContain("kpop");
  });

  it("reads KOPIS genres", () => {
    expect(genreKeysOf("PERFORMANCE", ["서양음악(클래식)"])).toEqual(["classical"]);
    expect(genreKeysOf("PERFORMANCE", ["무용(서양/한국무용)"])).toEqual(["stage_dance"]);
  });

  it("reads exhibition titles, since the source's genre is the same for all", () => {
    expect(genreKeysOf("EXHIBITION", ["전시/미술"], "모네 회화전")).toContain("painting");
    expect(genreKeysOf("EXHIBITION", ["전시/미술"], "사진전")).toContain("photography");
    // pieces are not sculpture, and the organiser's name is not the genre
    expect(genreKeysOf("EXHIBITION", ["전시/미술"], "[서울역사박물관] 다시 모은 조각들, 인사동의 시간")).toEqual([]);
    expect(genreKeysOf("EXHIBITION", ["전시/미술"], "[서울디자인재단] 현대카드 컬처프로젝트 31 웨인 티보 전")).toEqual([]);
    expect(genreKeysOf("EXHIBITION", ["전시/미술"], "2026 해치마당 미디어월 세 번째 전시")).toEqual(["media_art"]);
    expect(genreKeysOf("EXHIBITION", ["전시/미술"], "")).toEqual([]);
  });

  it("keeps a historical novel out of 비문학", () => {
    expect(genreKeysOf("BOOK", ["소설", "역사"])).toEqual(["novel", "history"]);
    expect(genreKeysOf("BOOK", ["역사"])).toEqual(["nonfiction", "history"]);
  });

  it("reads the Korean names seed works carry", () => {
    expect(genreKeysOf("FILM", ["코미디"])).toEqual(["comedy"]);
    expect(genreKeysOf("BOOK", ["소설"])).toContain("novel");
  });

  it("never returns a genre of another medium", () => {
    expect(genreKeysOf("FILM", ["rock", "소설", "Comedy"])).toEqual(["comedy"]);
    expect(genreKeysOf("ALBUM", ["Comedy", "drama"])).toEqual([]);
    for (const medium of ["FILM", "SERIES", "BOOK", "ALBUM", "TRACK", "PERFORMANCE", "EXHIBITION"] as const) {
      const all = GENRES.map((g) => g.ko).concat(GENRES.map((g) => g.key));
      for (const k of genreKeysOf(medium, all, "회화 사진")) expect(GENRE_BY_KEY[k].media).toContain(medium);
      expect(genresFor(medium).length).toBeGreaterThan(0);
    }
  });
});

describe("genre filter", () => {
  it("validates the genre key", () => {
    expect(worksQuerySchema.safeParse({ genre: "comedy" }).success).toBe(true);
    expect(worksQuerySchema.safeParse({ genre: "not_a_genre" }).success).toBe(false);
    expect(worksQuerySchema.safeParse({}).success).toBe(true);
  });

  it("keeps works of the genre, together with medium and q", async () => {
    const db = await freshDb();
    await importExternalWorks([
      work({ source: "TMDB", externalId: "movie:101", medium: "FILM", title: "Qxjzv Day", genres: ["Comedy", "Romance"] }),
      work({ source: "TMDB", externalId: "movie:102", medium: "FILM", title: "Zzgrim Night", genres: ["Horror"] }),
      work({ source: "TMDB", externalId: "tv:103", medium: "SERIES", title: "Qxjzv Show", genres: ["Comedy"] }),
    ], db);
    const titles = async (p: Parameters<typeof searchWorks>[0]) => (await searchWorks({ ...p, limit: 60 }, db)).works.map((w) => w.title);

    const films = await titles({ medium: "FILM", genre: "comedy" });
    expect(films).toContain("Qxjzv Day");
    expect(films).not.toContain("Zzgrim Night");
    expect(films).not.toContain("Qxjzv Show");
    expect(await titles({ genre: "comedy" })).toEqual(expect.arrayContaining(["Qxjzv Day", "Qxjzv Show"]));
    expect(await titles({ medium: "FILM", genre: "comedy", q: "qxjzv" })).toEqual(["Qxjzv Day"]);
    expect(await titles({ medium: "FILM", genre: "horror", q: "qxjzv" })).toEqual([]);
    expect((await searchWorks({ medium: "BOOK", genre: "comedy" }, db)).total).toBe(0);
    const [view] = (await searchWorks({ q: "Qxjzv Day" }, db)).works;
    expect(view.genreKeys).toEqual(["comedy", "romance"]);
  });
});
