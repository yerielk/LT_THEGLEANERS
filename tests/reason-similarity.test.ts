import { describe, it, expect, beforeEach } from "vitest";
import { and, eq, notInArray } from "drizzle-orm";
import { freshDb, anon, demo } from "./helpers";
import type { Db } from "../src/lib/db";
import { exhibitionItems, exhibitions, reasonEmbeddings, works } from "../src/lib/schema";
import { recommend } from "../src/lib/recommendation/engine";
import { invalidateReasonVectorCache, loadReasonVectors, reasonMatch, reasonScoreOf, REASON_FULL_MATCH, REASON_MIN_MATCH } from "../src/lib/recommendation/reason-vectors";
import { syncReasonEmbeddings } from "../src/lib/services/reason-embeddings";
import { createExhibition } from "../src/lib/services/exhibitions";
import { fakeEmbedder } from "./fakes/embedder";

let db: Db;
beforeEach(async () => { db = await freshDb(); invalidateReasonVectorCache(); });

const EX = "ex_on_things_left_unsaid";

/** Works that appear in no exhibition at all, so no editorial note exists for them. */
async function unmentionedWorks(n: number): Promise<string[]> {
  const mentioned = (await db.select({ id: exhibitionItems.workId }).from(exhibitionItems)).map((r) => r.id);
  const rows = await db.select({ id: works.id }).from(works).where(notInArray(works.id, mentioned)).orderBy(works.id).limit(n);
  return rows.map((r) => r.id);
}

describe("reason similarity (feature R)", () => {
  it("R is null and weights renormalise when no vectors exist", async () => {
    expect(await loadReasonVectors(db, { fresh: true })).toBeNull();
    const r = await recommend({ exhibitionId: EX, limit: 3 }, anon, db, { log: false });
    expect(r.recommendations.every((x) => x.scoreBreakdown.reason === null)).toBe(true);
    expect(r.recommendations.every((x) => x.score > 0)).toBe(true);
  });

  it("R is null for every candidate when the seeds have no vectors even though others do", async () => {
    await syncReasonEmbeddings(fakeEmbedder, db);
    invalidateReasonVectorCache();
    expect((await loadReasonVectors(db, { fresh: true }))!.byWork.size).toBeGreaterThan(0);
    const seeds = await unmentionedWorks(2);
    expect(seeds).toHaveLength(2);
    const r = await recommend({ seedWorkIds: seeds, limit: 3 }, anon, db, { log: false });
    expect(r.recommendations.every((x) => x.scoreBreakdown.reason === null)).toBe(true);
    expect(r.recommendations.every((x) => x.score > 0)).toBe(true);
  });

  it("rescales the pair cosine so the quoting threshold is 0 and the full match is 1", () => {
    expect(reasonScoreOf(REASON_MIN_MATCH)).toBe(0);
    expect(reasonScoreOf(REASON_MIN_MATCH - 0.1)).toBe(0);
    expect(reasonScoreOf((REASON_MIN_MATCH + REASON_FULL_MATCH) / 2)).toBeCloseTo(0.5, 6);
    expect(reasonScoreOf(REASON_FULL_MATCH + 0.2)).toBe(1);
  });

  it("scores candidates by their closest pair of stored sentences and quotes exactly that pair", async () => {
    await syncReasonEmbeddings(fakeEmbedder, db);
    invalidateReasonVectorCache();
    const r = await recommend({ exhibitionId: EX, limit: 5 }, anon, db, { log: false });
    const withR = r.recommendations.filter((x) => x.scoreBreakdown.reason !== null);
    expect(withR.length).toBeGreaterThan(0);
    const vectors = (await loadReasonVectors(db, { fresh: true }))!;
    const seedIds = r.seeds.map((s) => s.workId);
    for (const x of withR) {
      const m = reasonMatch(vectors, seedIds, x.workId)!;
      expect(x.scoreBreakdown.reason).toBeCloseTo(m.score, 3);
      // the score is the quote: a non-zero R comes with a why_echo reason, a zero R never does
      const echo = x.reasons.find((rr) => rr.type === "why_echo");
      expect(!!echo).toBe(m.score > 0);
      if (!echo) continue;
      expect(x.reasons[0].type).toBe("why_echo");
      expect(echo.text).toContain(`「${x.title}」`);
      expect(echo.text).toContain(`「${echo.evidenceWorkTitle}」`);
      expect(echo.text).toMatch(/^(편집팀이|다른 큐레이터가) 「/);
      expect(echo.evidenceWorkId).toBe(m.pair!.seed.workId);
      expect(echo.evidenceText).toBe(m.pair!.candidate.text);
      expect(seedIds).toContain(echo.evidenceWorkId);
      // the quoted candidate sentence is a real stored reason of that candidate
      const stored = await db.select({ text: reasonEmbeddings.text }).from(reasonEmbeddings).where(eq(reasonEmbeddings.workId, x.workId));
      expect(stored.map((s) => s.text)).toContain(echo.evidenceText);
    }
    expect(r.recommendations.some((x) => x.reasons.some((rr) => rr.type === "why_echo"))).toBe(true);
  });

  it("names the other curator when a quoted sentence comes from someone's public exhibition", async () => {
    const [candidate] = await unmentionedWorks(1);
    const seedNote = "조용한 슬픔이 오래 남는 가족 이야기";
    const { exhibition } = await createExhibition({ title: "Theirs", workIds: [candidate, "w_film_aftersun"], curatorNotes: [{ workId: candidate, note: seedNote }] }, demo, {}, db);
    await db.update(exhibitions).set({ visibility: "PUBLIC" }).where(eq(exhibitions.id, exhibition.id));
    await syncReasonEmbeddings(fakeEmbedder, db);
    invalidateReasonVectorCache();
    const vectors = (await loadReasonVectors(db, { fresh: true }))!;
    expect(vectors.byWork.get(candidate)?.map((x) => x.source)).toEqual(["EXHIBITION_NOTE"]);
    // seed on the same sentence so the pair is an exact match: the quote must say another curator wrote it
    const r = await recommend({ seedWorkIds: [candidate, "w_film_aftersun"], limit: 10 }, anon, db, { log: false });
    const echoes = r.recommendations.flatMap((x) => x.reasons.filter((rr) => rr.type === "why_echo"));
    for (const e of echoes) if (e.evidenceWorkId === candidate) expect(e.text).toContain("다른 큐레이터가 「");
  });

  it("never quotes a note from a private or draft exhibition", async () => {
    const secret = "비밀 전시의 문장 그믐달 아래 혼자 걷던 밤";
    const [candidate] = await unmentionedWorks(1);
    const { exhibition } = await createExhibition({ title: "Mine", workIds: [candidate, "w_film_aftersun"] }, demo, {}, db);
    await db.update(exhibitionItems).set({ curatorNote: secret }).where(and(eq(exhibitionItems.exhibitionId, exhibition.id), eq(exhibitionItems.workId, candidate)));
    await db.update(exhibitions).set({ visibility: "PRIVATE" }).where(eq(exhibitions.id, exhibition.id));
    await syncReasonEmbeddings(fakeEmbedder, db);
    invalidateReasonVectorCache();
    expect((await loadReasonVectors(db, { fresh: true }))!.byWork.has(candidate)).toBe(false);
    const r = await recommend({ exhibitionId: EX, limit: 10 }, demo, db, { log: false });
    expect(JSON.stringify(r)).not.toContain("그믐달");
  });

  it("stays deterministic with vectors present", async () => {
    await syncReasonEmbeddings(fakeEmbedder, db);
    invalidateReasonVectorCache();
    const a = await recommend({ exhibitionId: EX, limit: 5 }, anon, db, { log: false });
    const b = await recommend({ exhibitionId: EX, limit: 5 }, anon, db, { log: false });
    expect(a.recommendations).toEqual(b.recommendations);
  });
});
