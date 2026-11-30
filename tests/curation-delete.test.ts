import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { freshDb, code, demo, stranger, anon } from "./helpers";
import type { Db } from "../src/lib/db";
import { collectionItems, exhibitionItems, exhibitions, likes } from "../src/lib/schema";
import { createExhibition, deleteExhibition, getExhibition, listMine } from "../src/lib/services/exhibitions";
import { toggleLike, toggleSave } from "../src/lib/services/library";

let db: Db;
beforeEach(async () => { db = await freshDb(); });

async function make() {
  const { exhibition } = await createExhibition({ title: "지울 큐레이션", workIds: ["w_film_aftersun", "w_book_stoner"] }, demo, {}, db);
  return exhibition.id;
}

describe("deleting a curation from My rooms", () => {
  it("removes the curation, its works, likes and shelf entries", async () => {
    const id = await make();
    await toggleLike({ targetType: "CURATION", targetId: id }, demo, db);
    await toggleSave({ targetType: "CURATION", targetId: id }, demo, db);
    expect(await deleteExhibition(id, demo, db)).toEqual({ id });
    expect(await code(getExhibition(id, demo, db))).toBe("EXHIBITION_NOT_FOUND");
    expect((await listMine(demo, db)).map((e) => e.id)).not.toContain(id);
    expect(await db.select().from(exhibitionItems).where(eq(exhibitionItems.exhibitionId, id))).toHaveLength(0);
    expect(await db.select().from(likes).where(eq(likes.targetId, id))).toHaveLength(0);
    expect(await db.select().from(collectionItems).where(eq(collectionItems.targetId, id))).toHaveLength(0);
  });

  it("only lets the owner delete", async () => {
    const id = await make();
    expect(await code(deleteExhibition(id, stranger, db))).toBe("FORBIDDEN");
    expect(await code(deleteExhibition(id, anon, db))).toBe("UNAUTHORIZED");
    expect(await code(deleteExhibition("ex_missing", demo, db))).toBe("EXHIBITION_NOT_FOUND");
    expect(await db.select().from(exhibitions).where(eq(exhibitions.id, id))).toHaveLength(1);
  });
});
