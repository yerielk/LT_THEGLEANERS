import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { anon, code, demo, freshDb } from "./helpers";
import type { Db } from "../src/lib/db";
import type { Actor } from "../src/lib/services/actor";
import { user, workRequests, works } from "../src/lib/schema";
import {
  MAX_PENDING, canManageRequests, createWorkRequest, listMyWorkRequests, listWorkRequestsForTeam, markWorkRequestsSeen, pendingRequestCount, resolveWorkRequest,
} from "../src/lib/services/work-requests";

let db: Db;
const other: Actor = { userId: "u_other_requester", kind: "user", label: "other" };
const env = { url: process.env.BETTER_AUTH_URL, admins: process.env.LECTA_ADMIN_USER_IDS };

beforeEach(async () => {
  db = await freshDb();
  await db.insert(user).values({ id: other.userId!, name: "Other", email: "other@example.test" });
});
afterEach(() => {
  process.env.BETTER_AUTH_URL = env.url;
  process.env.LECTA_ADMIN_USER_IDS = env.admins;
  if (env.url === undefined) delete process.env.BETTER_AUTH_URL;
  if (env.admins === undefined) delete process.env.LECTA_ADMIN_USER_IDS;
});

const ask = (title: string, actor: Actor = demo, extra: Record<string, unknown> = {}) => createWorkRequest({ medium: "TRACK", title, ...extra }, actor, db);

describe("asking for a work", () => {
  it("records a request and returns the open one when asked twice", async () => {
    const first = await ask("밤양갱", demo, { creator: "비비", releaseYear: "2024", note: "" });
    expect(first.created).toBe(true);
    expect(first.request).toMatchObject({ status: "PENDING", title: "밤양갱", creator: "비비", releaseYear: 2024, note: null, unread: false });
    const again = await ask(" 밤 양갱 ");
    expect(again).toMatchObject({ created: false, request: { id: first.request.id } });
    expect((await listMyWorkRequests(demo, db)).requests).toHaveLength(1);
  });

  it("refuses anonymous visitors, empty titles and too many open requests", async () => {
    expect(await code(ask("밤양갱", anon))).toBe("UNAUTHORIZED");
    expect(await code(ask("   "))).toBe("VALIDATION_ERROR");
    expect(await code(createWorkRequest({ medium: "PODCAST", title: "x" }, demo, db))).toBe("VALIDATION_ERROR");
    for (let i = 0; i < MAX_PENDING; i++) await ask(`곡 ${i}`);
    expect(await code(ask("하나 더"))).toBe("RATE_LIMITED");
  });

  it("shows each person only their own requests", async () => {
    await ask("밤양갱");
    expect((await listMyWorkRequests(other, db)).requests).toEqual([]);
    expect(await listMyWorkRequests(anon, db)).toEqual({ requests: [], unread: 0 });
  });
});

describe("answering a request", () => {
  it("adds a work by hand, answers the same requests together, and tells each requester once", async () => {
    const mine = (await ask("밤양갱")).request;
    const theirs = (await ask("밤양갱", other)).request;
    const unrelated = (await ask("Supernova", other)).request;
    const pending = await listWorkRequestsForTeam("PENDING", demo, db);
    expect(pending.find((r) => r.id === mine.id)).toMatchObject({ sameCount: 1, requester: expect.any(String) });

    const out = await resolveWorkRequest(mine.id, {
      action: "create",
      work: { medium: "TRACK", title: "밤양갱", creator: "비비", releaseYear: 2024, synopsis: "", artworkUrl: "", sourceUrl: "https://example.com/bam" },
    }, demo, db);
    expect(out.resolved).toBe(2);
    expect(out.work).toMatchObject({ title: "밤양갱", creator: "비비", metadataStatus: "CURATED", artwork: null });

    const theirView = await listMyWorkRequests(other, db);
    expect(theirView.unread).toBe(1);
    expect(theirView.requests.find((r) => r.id === theirs.id)).toMatchObject({ status: "ADDED", unread: true, work: { id: out.work!.id } });
    expect(theirView.requests.find((r) => r.id === unrelated.id)).toMatchObject({ status: "PENDING", unread: false });

    expect(await markWorkRequestsSeen(other, db)).toEqual({ seen: 1 });
    expect((await listMyWorkRequests(other, db)).unread).toBe(0);
    expect(await markWorkRequestsSeen(other, db)).toEqual({ seen: 0 });
    expect(await code(resolveWorkRequest(mine.id, { action: "decline", reply: "x" }, demo, db))).toBe("CONFLICT");
  });

  it("links a work already in the catalog, or declines with a reply", async () => {
    const a = (await ask("Aftersun", demo, { medium: "FILM" })).request;
    expect((await resolveWorkRequest(a.id, { action: "link", workId: "w_film_aftersun" }, demo, db)).work?.id).toBe("w_film_aftersun");
    expect(await code(resolveWorkRequest((await ask("없는 곡")).request.id, { action: "link", workId: "w_nope_nope" }, demo, db))).toBe("WORK_NOT_FOUND");

    const b = (await ask("아무 노래")).request;
    await resolveWorkRequest(b.id, { action: "decline", reply: "같은 곡이 이미 있어요" }, demo, db);
    const [row] = await db.select().from(workRequests).where(eq(workRequests.id, b.id));
    expect(row).toMatchObject({ status: "DECLINED", reply: "같은 곡이 이미 있어요", workId: null });
  });

  it("refuses http artwork and anyone outside the team on a deployment", async () => {
    const r = (await ask("밤양갱")).request;
    const bad = { action: "create", work: { medium: "TRACK", title: "밤양갱", creator: "비비", artworkUrl: "http://example.com/a.jpg" } };
    expect(await code(resolveWorkRequest(r.id, bad, demo, db))).toBe("VALIDATION_ERROR");

    process.env.BETTER_AUTH_URL = "https://lecta.example.com";
    process.env.LECTA_ADMIN_USER_IDS = other.userId!;
    expect(canManageRequests(demo)).toBe(false);
    expect(canManageRequests(other)).toBe(true);
    expect(await code(resolveWorkRequest(r.id, { action: "decline", reply: "x" }, demo, db))).toBe("FORBIDDEN");
    expect(await code(listWorkRequestsForTeam("PENDING", demo, db))).toBe("FORBIDDEN");
    expect(await pendingRequestCount(demo, db)).toBe(0);
    expect(await pendingRequestCount(other, db)).toBe(1);
    expect(await code(listWorkRequestsForTeam("PENDING", anon, db))).toBe("UNAUTHORIZED");
  });

  it("keeps pointing at the surviving work when duplicates are merged", async () => {
    const { mergeTwins } = await import("../src/lib/services/work-twins");
    const [seed] = await db.select().from(works).where(eq(works.id, "w_film_aftersun"));
    await db.insert(works).values({ ...seed, id: "w_tmdb_copy", externalSource: "TMDB", externalId: "965150", metadataStatus: "VERIFIED" });
    const r = (await ask("Aftersun", demo, { medium: "FILM" })).request;
    await resolveWorkRequest(r.id, { action: "link", workId: "w_tmdb_copy" }, demo, db);
    await mergeTwins({ apply: true }, db);
    const [row] = await db.select().from(workRequests).where(eq(workRequests.id, r.id));
    expect(row.workId).toBe("w_film_aftersun");
  });
});
