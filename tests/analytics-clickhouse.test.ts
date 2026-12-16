import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushAnalytics, recordUserEvent, sendRecommendationEvents, type RecommendationEventRow } from "../src/lib/analytics/clickhouse";
import type { Actor } from "../src/lib/services/actor";

const row: RecommendationEventRow = {
  id: "rev_1", userId: "u_1", exhibitionId: null, seedWorkIds: ["w_a", "w_b"], candidateWorkId: "w_c",
  score: 0.42, scoreBreakdown: { S: 0.5, W: null }, modelVersion: "coldstart-v1", action: "EXPOSED",
  createdAt: new Date("2026-12-13T01:02:03.456Z"),
};

describe("ClickHouse analytics sink", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    delete process.env.CLICKHOUSE_URL;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete process.env.CLICKHOUSE_URL;
  });

  it("does nothing while CLICKHOUSE_URL is unset", async () => {
    sendRecommendationEvents([row]);
    await flushAnalytics();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends JSONEachRow with async_insert to the configured server", async () => {
    process.env.CLICKHOUSE_URL = "http://ch.test:8123/";
    fetchMock.mockResolvedValue(new Response("", { status: 200 }));
    sendRecommendationEvents([row, { ...row, id: "rev_2" }]);
    await flushAnalytics();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    const u = new URL(url);
    expect(u.origin).toBe("http://ch.test:8123");
    expect(u.searchParams.get("query")).toBe("INSERT INTO recommendation_events FORMAT JSONEachRow");
    expect(u.searchParams.get("async_insert")).toBe("1");
    expect(u.searchParams.get("wait_for_async_insert")).toBe("1");
    const lines = String(init.body).split("\n").map((l) => JSON.parse(l));
    expect(lines.map((l) => l.id)).toEqual(["rev_1", "rev_2"]);
    expect(lines[0]).toEqual({
      id: "rev_1", user_id: "u_1", exhibition_id: null, seed_work_ids: ["w_a", "w_b"], candidate_work_id: "w_c",
      score: 0.42, score_breakdown: { S: 0.5, W: null }, model_version: "coldstart-v1", action: "EXPOSED",
      created_at: "2026-12-13T01:02:03.456Z",
    });
  });

  it("logs and swallows failures so the caller is never affected", async () => {
    process.env.CLICKHOUSE_URL = "http://ch.test:8123";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(new Response("Table lecta.recommendation_events does not exist", { status: 404 }));
    fetchMock.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    expect(() => sendRecommendationEvents([row])).not.toThrow();
    expect(() => sendRecommendationEvents([row])).not.toThrow();
    await flushAnalytics();
    expect(warn).toHaveBeenCalledTimes(2);
    const logged = warn.mock.calls.map((c) => String(c[0])).join("\n");
    expect(logged).toContain("does not exist");
    expect(logged).toContain("ECONNREFUSED");
  });

  it("records a signed-in person's action in user_events", async () => {
    process.env.CLICKHOUSE_URL = "http://ch.test:8123";
    fetchMock.mockResolvedValue(new Response("", { status: 200 }));
    const user: Actor = { userId: "u_1", kind: "user", label: "Kim" };
    recordUserEvent(user, { type: "WORK_VIEWED", targetType: "WORK", targetId: "w_c", props: { via: "recommendation" } });
    await flushAnalytics();

    const [url, init] = fetchMock.mock.calls[0];
    expect(new URL(url).searchParams.get("query")).toBe("INSERT INTO user_events FORMAT JSONEachRow");
    const ev = JSON.parse(String(init.body));
    expect(ev).toMatchObject({
      user_id: "u_1", event_type: "WORK_VIEWED", target_type: "WORK", target_id: "w_c", actor_kind: "user",
      props: { via: "recommendation" },
    });
    expect(ev.event_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(Number.isNaN(Date.parse(ev.created_at))).toBe(false);
    expect(JSON.stringify(ev)).not.toContain("Kim"); // the display name never leaves the app
  });

  it("does not track anonymous visitors", async () => {
    process.env.CLICKHOUSE_URL = "http://ch.test:8123";
    recordUserEvent({ userId: null, kind: "anonymous", label: "anonymous" }, { type: "WORK_VIEWED", targetType: "WORK", targetId: "w_c" });
    await flushAnalytics();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("skips empty batches", async () => {
    process.env.CLICKHOUSE_URL = "http://ch.test:8123";
    sendRecommendationEvents([]);
    await flushAnalytics();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
