import { describe, it, expect, beforeEach } from "vitest";
import { and, eq, notInArray } from "drizzle-orm";
import { freshDb, anon, demo } from "./helpers";
import type { Db } from "../src/lib/db";
import { exhibitionItems, exhibitions, reasonEmbeddings, works } from "../src/lib/schema";
import { recommend } from "../src/lib/recommendation/engine";
import { invalidateReasonVectorCache, loadReasonVectors, meanVector, cosineF64 } from "../src/lib/recommendation/reason-vectors";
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

  it("scores candidates by their stored reason vectors and quotes the closest pair of sentences", async () => {
    await syncReasonEmbeddings(fakeEmbedder, db);
    invalidateReasonVectorCache();
    const r = await recommend({ exhibitionId: EX, limit: 5 }, anon, db, { log: false });
    const withR = r.recommendations.filter((x) => x.scoreBreakdown.reason !== null);
    expect(withR.length).toBeGreaterThan(0);
    // R is the cosine between the candidate's vector and the seeds' mean vector, rounded like the other parts
    const vectors = (await loadReasonVectors(db, { fresh: true }))!;
    const seedMean = meanVector(r.seeds.map((s) => vectors.byWork.get(s.workId)).filter((v): v is Float64Array => !!v))!;
    for (const x of withR) expect(x.scoreBreakdown.reason).toBeCloseTo(Math.max(0, cosineF64(seedMean, vectors.byWork.get(x.workId)!)), 3);
    const echo = r.recommendations.flatMap((x) => x.reasons.filter((rr) => rr.type === "why_echo").map((rr) => ({ x, rr })));
    expect(echo.length).toBeGreaterThan(0);
    for (const { x, rr } of echo) {
      expect(x.reasons[0].type).toBe("why_echo");
      expect(rr.text).toContain(`「${x.title}」`);
      expect(rr.text).toContain(`「${rr.evidenceWorkTitle}」`);
      expect(r.seeds.map((s) => s.workId)).toContain(rr.evidenceWorkId);
      // the quoted candidate sentence is a real stored reason of that candidate
      const stored = await db.select({ text: reasonEmbeddings.text }).from(reasonEmbeddings).where(eq(reasonEmbeddings.workId, x.workId));
      expect(stored.map((s) => s.text)).toContain(rr.evidenceText);
    }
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
