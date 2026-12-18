import { describe, it, expect, beforeEach } from "vitest";
import { freshDb, anon } from "./helpers";
import type { Db } from "../src/lib/db";
import { recommend } from "../src/lib/recommendation/engine";
import { FEATURE_OF_BREAKDOWN } from "../src/lib/recommendation/fit";
import { DEFAULT_WEIGHTS } from "../src/lib/recommendation/weights";
import { getWorksByIds } from "../src/lib/services/works";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENAI_API_KEY;
});

const genreOf = (r: Awaited<ReturnType<typeof recommend>>, id: string) => r.recommendations.find((x) => x.workId === id)?.scoreBreakdown.genre;

describe("shared genre (G)", () => {
  it("is a weighted feature the weight fitting learns too", () => {
    expect(DEFAULT_WEIGHTS.G).toBeGreaterThan(0);
    expect(Object.values(DEFAULT_WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(FEATURE_OF_BREAKDOWN.genre).toBe("G");
  });

  it("carries a film's SF over to SF books, and leaves a novel sharing nothing at 0", async () => {
    // Her and Eternal Sunshine: 로맨스, SF, 드라마
    const r = await recommend({ seedWorkIds: ["w_film_her", "w_film_eternal_sunshine"], targetMedium: "BOOK", limit: 10 }, anon, db, { log: false });
    const sfBooks = r.recommendations.filter((x) => ["w_book_klara", "w_book_never_let_me_go", "w_book_1984"].includes(x.workId));
    expect(sfBooks.length).toBeGreaterThan(0);
    // a novel that shares neither SF nor 로맨스 with the seeds
    const works = await getWorksByIds(r.recommendations.map((x) => x.workId), db);
    const plain = r.recommendations.filter((x) => works.find((w) => w.id === x.workId)!.genreKeys.every((k) => k === "novel" || k === "classic"));
    for (const b of plain) expect(b.scoreBreakdown.genre).toBe(0);
    for (const b of sfBooks) expect(b.scoreBreakdown.genre).toBeGreaterThan(0);
    const klara = r.recommendations.find((x) => x.workId === "w_book_klara");
    expect(klara?.reasons.find((x) => x.type === "shared_genre")?.text).toMatch(/같은 SF 장르$/);
  });

  it("is missing when the seeds' genres mean nothing in the candidate's medium", async () => {
    // Aftersun is only 드라마, which books do not have
    const r = await recommend({ seedWorkIds: ["w_film_aftersun"], targetMedium: "BOOK", limit: 10 }, anon, db, { log: false });
    for (const x of r.recommendations) expect(x.scoreBreakdown.genre).toBeNull();
  });

  it("counts a genre most of the medium carries for little, and never names it as a reason", async () => {
    // Paterson is 드라마 and 코미디; among films 코미디 is far rarer than 드라마
    const r = await recommend({ seedWorkIds: ["w_film_paterson"], targetMedium: "FILM", limit: 10 }, anon, db, { log: false });
    const dramaOnly = r.recommendations.filter((x) => ["w_film_aftersun", "w_film_perfect_days", "w_film_moonlight", "w_film_drive_my_car", "w_film_columbus", "w_film_poetry", "w_film_little_forest"].includes(x.workId));
    const comedyDrama = r.recommendations.filter((x) => ["w_film_lady_bird", "w_film_grand_budapest"].includes(x.workId));
    for (const d of dramaOnly) {
      for (const c of comedyDrama) expect(c.scoreBreakdown.genre!).toBeGreaterThan(d.scoreBreakdown.genre!);
      expect(d.reasons.some((x) => x.type === "shared_genre")).toBe(false);
    }
    expect(genreOf(r, "w_film_lady_bird") ?? 1).toBe(1);
  });
});
