import { beforeEach, describe, expect, it, vi } from "vitest";
import { freshDb, anon, demo } from "./helpers";
import type { Db } from "../src/lib/db";
import type { Actor } from "../src/lib/services/actor";
import { userEvents } from "../src/lib/schema";
import { recordUserEvent } from "../src/lib/services/user-events";
import { createShelf, ensureLike, ensureSave, toggleLike, toggleSave } from "../src/lib/services/library";

let db: Db;
beforeEach(async () => { db = await freshDb(); });

const agent: Actor = { ...demo, kind: "agent", label: "agent (x)" };
const rows = () => db.select().from(userEvents).orderBy(userEvents.createdAt);
const work = { targetType: "WORK", targetId: "w_film_aftersun" };

describe("user_events", () => {
  it("records a signed-in person's action", async () => {
    await recordUserEvent(demo, { type: "LIKED", targetType: "WORK", targetId: "w_x" }, db);
    const [row] = await rows();
    expect(row).toMatchObject({ userId: demo.userId, eventType: "LIKED", targetType: "WORK", targetId: "w_x", actorKind: "demo", props: {} });
  });

  it("skips anonymous visitors", async () => {
    await recordUserEvent(anon, { type: "LIKED", targetType: "WORK", targetId: "w_x" }, db);
    expect(await rows()).toHaveLength(0);
  });

  it("never throws when the insert fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const broken = { insert() { throw new Error("boom"); } } as unknown as Db;
    await expect(recordUserEvent(demo, { type: "LIKED", targetType: "WORK", targetId: "w_x" }, broken)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0]).startsWith("[user-events]")).toBe(true);
    warn.mockRestore();
  });

  it("toggleLike records LIKED then UNLIKED", async () => {
    await toggleLike(work, demo, db);
    await toggleLike(work, demo, db);
    expect((await rows()).map((r) => r.eventType)).toEqual(["LIKED", "UNLIKED"]);
  });

  it("ensureLike records only a new like, as the agent", async () => {
    await ensureLike(work, agent, db);
    await ensureLike(work, agent, db);
    const got = await rows();
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ eventType: "LIKED", actorKind: "agent" });
  });

  it("toggleSave records save, move and remove, never a no-op", async () => {
    const first = await toggleSave({ ...work, action: "save" }, demo, db);
    await toggleSave({ ...work, action: "save" }, demo, db);
    const folder = await createShelf({ name: "겨울" }, demo, db);
    await toggleSave({ ...work, action: "move", collectionId: folder.id }, demo, db);
    await toggleSave({ ...work, action: "remove" }, demo, db);
    await toggleSave({ ...work, action: "remove" }, demo, db);
    const got = await rows();
    expect(got.map((r) => [r.eventType, r.props])).toEqual([
      ["SAVED", { shelf_id: first.shelf.id }],
      ["SAVED", { shelf_id: folder.id, action: "move" }],
      ["UNSAVED", {}],
    ]);
  });

  it("ensureSave records only a new save", async () => {
    const first = await ensureSave(work, demo, db);
    await ensureSave(work, demo, db);
    const got = await rows();
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ eventType: "SAVED", props: { shelf_id: first.shelf.id } });
  });
});
