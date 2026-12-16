import type { InferInsertModel } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { recommendationEvents } from "../schema";
import type { Actor } from "../services/actor";

/**
 * Optional analytics sink (docs/clickhouse-lab.md). With CLICKHOUSE_URL set, events are sent straight to ClickHouse
 * as they happen; unset (production today), nothing here does anything.
 *
 * Every write is fire-and-forget and only logs on failure, so analytics can never slow down or break a request.
 * recommendation_events is also kept in Postgres (`npm run ch:load` backfills what did not arrive); user_events
 * lives only in ClickHouse.
 */

export type ClickHouseConfig = { url: string; user: string; password: string; database: string };

export function clickhouseConfig(defaultUrl?: string): ClickHouseConfig | null {
  const url = process.env.CLICKHOUSE_URL || defaultUrl;
  if (!url) return null;
  return {
    url: url.replace(/\/$/, ""),
    user: process.env.CLICKHOUSE_USER || "lecta",
    password: process.env.CLICKHOUSE_PASSWORD || "lecta",
    database: process.env.CLICKHOUSE_DB || "lecta",
  };
}

/** Runs one statement over the HTTP interface. `params` become ClickHouse settings; `body` follows the query. */
export async function clickhouseQuery(cfg: ClickHouseConfig, query: string, opts: { params?: Record<string, string>; body?: string } = {}): Promise<string> {
  const qs = new URLSearchParams({ database: cfg.database, ...opts.params });
  if (opts.body !== undefined) qs.set("query", query);
  const res = await fetch(`${cfg.url}/?${qs}`, {
    method: "POST",
    headers: { "X-ClickHouse-User": cfg.user, "X-ClickHouse-Key": cfg.password },
    body: opts.body ?? query,
    signal: AbortSignal.timeout(10_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`ClickHouse ${res.status}: ${text.trim()}`);
  return text;
}

/** The table the app writes to. Created by `npm run ch:load`, never by the app. */
export const RECOMMENDATION_EVENTS_DDL = `CREATE TABLE IF NOT EXISTS recommendation_events (
  id String,
  user_id Nullable(String),
  exhibition_id Nullable(String),
  seed_work_ids Array(String),
  candidate_work_id String,
  score Float32,
  score_breakdown Map(String, Nullable(Float64)),
  model_version LowCardinality(String),
  action LowCardinality(String),
  created_at DateTime64(6)
) ENGINE = MergeTree
PARTITION BY toYYYYMM(created_at)
ORDER BY (model_version, action, created_at)`;

/** createdAt is required so that both stores hold the same timestamp. */
export type RecommendationEventRow = InferInsertModel<typeof recommendationEvents> & { createdAt: Date };

export function toClickHouseRow(r: RecommendationEventRow) {
  return {
    id: r.id,
    user_id: r.userId ?? null,
    exhibition_id: r.exhibitionId ?? null,
    seed_work_ids: r.seedWorkIds,
    candidate_work_id: r.candidateWorkId,
    score: r.score,
    score_breakdown: r.scoreBreakdown,
    model_version: r.modelVersion,
    action: r.action,
    created_at: r.createdAt.toISOString(),
  };
}

const inFlight = new Set<Promise<void>>();

/**
 * Sends rows without waiting. async_insert lets ClickHouse batch many small inserts on the server, which matters
 * because every plain INSERT becomes its own data part; wait_for_async_insert=1 still reports a failed flush back
 * to this request so it can be logged.
 */
function insertAsync(table: string, rows: object[]): void {
  const cfg = clickhouseConfig();
  if (!cfg || rows.length === 0) return;
  const body = rows.map((r) => JSON.stringify(r)).join("\n");
  const p = clickhouseQuery(cfg, `INSERT INTO ${table} FORMAT JSONEachRow`, {
    body,
    params: { async_insert: "1", wait_for_async_insert: "1", date_time_input_format: "best_effort" },
  })
    .then(() => undefined)
    .catch((e: unknown) => console.warn(`[analytics] ${table} not sent to ClickHouse (${rows.length} rows): ${e instanceof Error ? e.message : e}`))
    .finally(() => inFlight.delete(p));
  inFlight.add(p);
}

export function sendRecommendationEvents(rows: RecommendationEventRow[]): void {
  insertAsync("recommendation_events", rows.map(toClickHouseRow));
}

/**
 * One row per thing a person did, in the order they did it: the behaviour log a customer profile is built from.
 * Sorted by person first, so reading one person's history touches only their few granules.
 */
export const USER_EVENTS_DDL = `CREATE TABLE IF NOT EXISTS user_events (
  event_id UUID,
  user_id String,
  event_type LowCardinality(String),
  target_type LowCardinality(String),
  target_id String,
  actor_kind LowCardinality(String),
  props Map(String, String),
  created_at DateTime64(3)
) ENGINE = MergeTree
PARTITION BY toYYYYMM(created_at)
ORDER BY (user_id, created_at)`;

export type UserEventType = "LIKED" | "UNLIKED" | "SAVED" | "UNSAVED" | "WORK_VIEWED";

export type UserEvent = {
  type: UserEventType;
  targetType: "WORK" | "CURATION";
  targetId: string;
  /** Where or how it happened, e.g. { via: "recommendation" }. */
  props?: Record<string, string>;
};

/** Records what a signed-in person (or the local demo user, or an agent acting for one) did. Anonymous visits are not tracked. */
export function recordUserEvent(actor: Actor, e: UserEvent): void {
  if (!actor.userId) return;
  insertAsync("user_events", [{
    event_id: randomUUID(),
    user_id: actor.userId,
    event_type: e.type,
    target_type: e.targetType,
    target_id: e.targetId,
    actor_kind: actor.kind,
    props: e.props ?? {},
    created_at: new Date().toISOString(),
  }]);
}

/** Waits for sends still in flight. For scripts and tests that exit right after recording. */
export async function flushAnalytics(): Promise<void> {
  await Promise.all([...inFlight]);
}
