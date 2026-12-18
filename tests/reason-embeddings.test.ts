import { describe, it, expect, beforeEach } from "vitest";
import { and, eq } from "drizzle-orm";
import { freshDb, demo } from "./helpers";
import type { Db } from "../src/lib/db";
import { exhibitionItems, exhibitions, reasonEmbeddings, workReasonVectors } from "../src/lib/schema";
import { createExhibition } from "../src/lib/services/exhibitions";
import { collectReasonTexts, syncReasonEmbeddings, textHash, MAX_REASON_CHARS } from "../src/lib/services/reason-embeddings";
import { fakeEmbedder } from "./fakes/embedder";

let db: Db;
beforeEach(async () => { db = await freshDb(); });

/** Created through the service, notes written straight to the table (the API caps and trims notes; the job must not rely on that). */
async function demoExhibition(notes: string[], visibility?: "PUBLIC" | "PRIVATE" | "UNLISTED") {
  const works = ["w_film_aftersun", "w_book_stoner", "w_album_pink_moon"].slice(0, Math.max(2, notes.length));
  const { exhibition } = await createExhibition({ title: "Mine", workIds: works }, demo, {}, db);
  for (const [i, w] of works.entries()) {
    await db.update(exhibitionItems).set({ curatorNote: notes[i] ?? null }).where(and(eq(exhibitionItems.exhibitionId, exhibition.id), eq(exhibitionItems.workId, w)));
  }
  if (visibility) await db.update(exhibitions).set({ visibility }).where(eq(exhibitions.id, exhibition.id));
  return exhibition.id;
}

describe("collectReasonTexts", () => {
  it("collects only public and editorial notes", async () => {
    const draft = await demoExhibition(["draft note one", "draft note two"]);
    const priv = await demoExhibition(["private note"], "PRIVATE");
    const unl = await demoExhibition(["unlisted note"], "UNLISTED");
    const pub = await demoExhibition(["public note"], "PUBLIC");
    const rows = await collectReasonTexts(db);
    const byEx = (id: string) => rows.filter((r) => r.exhibitionId === id);
    expect(byEx(draft)).toHaveLength(0);
    expect(byEx(priv)).toHaveLength(0);
    expect(byEx(unl)).toHaveLength(0);
    expect(byEx(pub).map((r) => [r.source, r.text])).toEqual([["EXHIBITION_NOTE", "public note"]]);
    expect(rows.some((r) => r.source === "EDITORIAL_REASON")).toBe(true);
    expect(rows.filter((r) => r.source === "EDITORIAL_REASON").every((r) => r.text.trim() === r.text && r.text.length > 0)).toBe(true);
  });

  it("includes editorial notes even when the exhibition is not public", async () => {
    const [ed] = await db.select().from(exhibitions).where(eq(exhibitions.isEditorial, true)).limit(1);
    await db.update(exhibitions).set({ visibility: "PRIVATE" }).where(eq(exhibitions.id, ed.id));
    const rows = await collectReasonTexts(db);
    expect(rows.some((r) => r.exhibitionId === ed.id && r.source === "EDITORIAL_REASON")).toBe(true);
  });

  it("skips whitespace notes and truncates long ones", async () => {
    const id = await demoExhibition(["   ", "가".repeat(2000), "  padded  "], "PUBLIC");
    const rows = (await collectReasonTexts(db)).filter((r) => r.exhibitionId === id);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.text.length).sort((a, b) => a - b)).toEqual(["padded".length, MAX_REASON_CHARS]);
    expect(rows.some((r) => r.text === "padded")).toBe(true);
    expect(textHash("  padded  ")).toBe(textHash("padded"));
  });
});

describe("syncReasonEmbeddings", () => {
  it("embeds once, then keeps unchanged rows and removes deleted ones", async () => {
    const a = await syncReasonEmbeddings(fakeEmbedder, db, { batchSize: 5 });
    expect(a.embedded).toBeGreaterThan(0);
    expect(a.removed).toBe(0);
    const b = await syncReasonEmbeddings(fakeEmbedder, db);
    expect(b.embedded).toBe(0);
    expect(b.kept).toBe(a.embedded);
    const [victim] = await db.select().from(reasonEmbeddings).limit(1);
    await db.delete(exhibitionItems).where(eq(exhibitionItems.id, victim.sourceId));
    const c = await syncReasonEmbeddings(fakeEmbedder, db);
    expect(c.removed).toBe(1);
    expect(c.embedded).toBe(0);
  });

  it("re-embeds a row whose text changed", async () => {
    await syncReasonEmbeddings(fakeEmbedder, db);
    const [item] = await db.select().from(reasonEmbeddings).limit(1);
    await db.update(exhibitionItems).set({ curatorNote: "completely new words here" }).where(eq(exhibitionItems.id, item.sourceId));
    const r = await syncReasonEmbeddings(fakeEmbedder, db);
    expect(r.embedded).toBe(1);
    const [row] = await db.select().from(reasonEmbeddings).where(eq(reasonEmbeddings.sourceId, item.sourceId));
    expect(row.text).toBe("completely new words here");
  });

  it("writes one unit-length mean vector per work and drops vectors of works with no reasons", async () => {
    const r = await syncReasonEmbeddings(fakeEmbedder, db);
    const vecs = await db.select().from(workReasonVectors);
    expect(vecs.length).toBe(r.works);
    const rows = await db.select().from(reasonEmbeddings);
    for (const v of vecs) {
      expect(Math.abs(Math.sqrt(v.vector.reduce((s, x) => s + x * x, 0)) - 1)).toBeLessThan(1e-6);
      expect(v.reasonCount).toBe(rows.filter((x) => x.workId === v.workId).length);
      expect(v.model).toBe("fake-8");
    }
    const gone = vecs[0].workId;
    await db.update(exhibitionItems).set({ curatorNote: null }).where(eq(exhibitionItems.workId, gone));
    await syncReasonEmbeddings(fakeEmbedder, db);
    const after = await db.select().from(workReasonVectors).where(eq(workReasonVectors.workId, gone));
    expect(after).toHaveLength(0);
  });
});
