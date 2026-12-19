import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { anon, code, demo, freshDb } from "./helpers";
import type { Db } from "../src/lib/db";
import type { Actor } from "../src/lib/services/actor";
import { user } from "../src/lib/schema";
import { MAX_FEEDBACK_PER_DAY, createFeedback, listFeedbackForTeam } from "../src/lib/services/feedback";

let db: Db;
const other: Actor = { userId: "u_feedback_other", kind: "user", label: "other" };
const env = { url: process.env.BETTER_AUTH_URL, admins: process.env.LECTA_ADMIN_USER_IDS };

beforeEach(async () => {
  db = await freshDb();
  await db.insert(user).values({ id: other.userId!, name: "Other", email: "fb-other@example.test" });
});
afterEach(() => {
  process.env.BETTER_AUTH_URL = env.url;
  process.env.LECTA_ADMIN_USER_IDS = env.admins;
  if (env.url === undefined) delete process.env.BETTER_AUTH_URL;
  if (env.admins === undefined) delete process.env.LECTA_ADMIN_USER_IDS;
});

describe("feedback to the team", () => {
  it("records a note with its kind and page, and shows it to the team newest first", async () => {
    await createFeedback({ kind: "IDEA", message: "첫 번째", page: "/discover" }, demo, db);
    const second = await createFeedback({ kind: "BUG", message: "  저장이 안 돼요\u0000 ", page: "https://evil.test" }, other, db);
    expect(second).toMatchObject({ kind: "BUG", message: "저장이 안 돼요", page: null });
    const list = await listFeedbackForTeam(demo, db);
    expect(list.map((f) => f.message)).toEqual(["저장이 안 돼요", "첫 번째"]);
    expect(list[1]).toMatchObject({ kind: "IDEA", page: "/discover", author: expect.any(String) });
  });

  it("refuses anonymous visitors, empty notes, unknown kinds and too many notes a day", async () => {
    expect(await code(createFeedback({ message: "hi" }, anon, db))).toBe("UNAUTHORIZED");
    expect(await code(createFeedback({ message: "   " }, demo, db))).toBe("VALIDATION_ERROR");
    expect(await code(createFeedback({ kind: "SPAM", message: "x" }, demo, db))).toBe("VALIDATION_ERROR");
    expect((await createFeedback({ message: "x" }, demo, db)).kind).toBe("OTHER");
    for (let i = 1; i < MAX_FEEDBACK_PER_DAY; i++) await createFeedback({ message: `note ${i}` }, demo, db);
    expect(await code(createFeedback({ message: "one more" }, demo, db))).toBe("RATE_LIMITED");
  });

  it("is read only by the team on a deployment", async () => {
    process.env.BETTER_AUTH_URL = "https://lecta.example";
    process.env.LECTA_ADMIN_USER_IDS = demo.userId!;
    expect(await code(listFeedbackForTeam(other, db))).toBe("FORBIDDEN");
    expect(await code(listFeedbackForTeam(anon, db))).toBe("UNAUTHORIZED");
    expect(await listFeedbackForTeam(demo, db)).toEqual([]);
  });
});
