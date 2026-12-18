import { describe, it, expect, beforeEach } from "vitest";
import { sql } from "drizzle-orm";
import { freshDb } from "./helpers";
import { recommendationModels, workLinks } from "../src/lib/schema";
import type { Db } from "../src/lib/db";

let db: Db;
beforeEach(async () => { db = await freshDb(); });

describe("taste engine v2 schema", () => {
  it("creates the new tables and the wikidata column", async () => {
    const tables = await db.execute(sql`select table_name from information_schema.tables where table_schema = 'public'`);
    const names = (tables.rows as { table_name: string }[]).map((r) => r.table_name);
    for (const t of ["work_links", "reason_embeddings", "work_reason_vectors", "recommendation_models"]) expect(names).toContain(t);
    const cols = await db.execute(sql`select column_name from information_schema.columns where table_name = 'works'`);
    expect((cols.rows as { column_name: string }[]).map((r) => r.column_name)).toContain("wikidata_id");
  });

  it("allows only one active model", async () => {
    await db.insert(recommendationModels).values({ version: "a", weights: { S: 1 }, active: true });
    await expect(db.insert(recommendationModels).values({ version: "b", weights: { S: 1 }, active: true })).rejects.toThrow();
    await db.insert(recommendationModels).values({ version: "c", weights: { S: 1 }, active: false });
  });

  it("refuses a duplicate link in the same direction", async () => {
    const row = { fromWorkId: "w_series_pachinko", toWorkId: "w_book_pachinko", relation: "BASED_ON", source: "WIKIDATA", sourceProperty: "P144", confidence: 1 };
    await db.insert(workLinks).values({ id: "wl_1", ...row });
    await expect(db.insert(workLinks).values({ id: "wl_2", ...row })).rejects.toThrow();
  });
});
