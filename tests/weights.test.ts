import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { freshDb, anon, demo } from "./helpers";
import type { Db } from "../src/lib/db";
import { recommendationEvents } from "../src/lib/schema";
import { recommend } from "../src/lib/recommendation/engine";
import { BASELINE_VERSION, DEFAULT_WEIGHTS, invalidateModelCache, loadActiveModel, saveModel } from "../src/lib/recommendation/weights";
import { createExhibition, addItem } from "../src/lib/services/exhibitions";
import { recordRecommendationClick } from "../src/lib/services/recommendation-events";

let db: Db;
beforeEach(async () => { db = await freshDb(); invalidateModelCache(); });

describe("model weights", () => {
  it("falls back to the baseline when no model is active", async () => {
    expect(await loadActiveModel(db, { fresh: true })).toEqual({ version: BASELINE_VERSION, weights: DEFAULT_WEIGHTS });
  });
  it("uses the active model's version and fills missing keys with defaults", async () => {
    await saveModel(db, { version: "learned-v2-20261219", weights: { S: 0.5, W: 0.5 }, activate: true });
    const m = await loadActiveModel(db, { fresh: true });
    expect(m.version).toBe("learned-v2-20261219");
    expect(m.weights).toEqual({ ...DEFAULT_WEIGHTS, S: 0.5, W: 0.5 });
    const r = await recommend({ exhibitionId: "ex_on_things_left_unsaid", limit: 2 }, anon, db, { log: false });
    expect(r.algorithmVersion).toBe("learned-v2-20261219");
  });
  it("activating a second model deactivates the first", async () => {
    await saveModel(db, { version: "a", weights: {}, activate: true });
    await saveModel(db, { version: "b", weights: {}, activate: true });
    expect((await loadActiveModel(db, { fresh: true })).version).toBe("b");
  });
  it("records the model version on EXPOSED, ADDED and CLICKED", async () => {
    const { exhibition: ex } = await createExhibition({ title: "v", workIds: ["w_film_burning", "w_book_vegetarian"] }, demo, {}, db);
    const r = await recommend({ exhibitionId: ex.id, limit: 1 }, demo, db);
    const pick = r.recommendations[0].workId;
    await addItem(ex.id, { workId: pick, fromRecommendation: true, score: 0.5, modelVersion: r.algorithmVersion }, demo, db);
    await recordRecommendationClick(demo, { exhibitionId: ex.id, workId: pick, modelVersion: r.algorithmVersion }, db);
    const rows = await db.select().from(recommendationEvents).where(eq(recommendationEvents.candidateWorkId, pick));
    expect(rows.map((x) => x.action).sort()).toEqual(["ADDED", "CLICKED", "EXPOSED"]);
    expect(new Set(rows.map((x) => x.modelVersion))).toEqual(new Set([BASELINE_VERSION]));
    expect(rows.find((x) => x.action === "CLICKED")!.seedWorkIds).toContain("w_film_burning");
  });
  it("writes 'unknown' when the client sends no version", async () => {
    const { exhibition: ex } = await createExhibition({ title: "v", workIds: ["w_film_burning", "w_book_vegetarian"] }, demo, {}, db);
    await addItem(ex.id, { workId: "w_album_blue", fromRecommendation: true }, demo, db);
    const [row] = await db.select().from(recommendationEvents).where(eq(recommendationEvents.action, "ADDED"));
    expect(row.modelVersion).toBe("unknown");
  });
});
