import { Client } from "pg";
import { databaseUrl } from "../src/lib/db";
import { clickhouseConfig, clickhouseQuery, RECOMMENDATION_EVENTS_DDL, USER_EVENTS_DDL } from "../src/lib/analytics/clickhouse";
import { loadEnv } from "./env";

// Copies Lecta's event-like Postgres tables into the local ClickHouse sandbox (docs/clickhouse-lab.md). Safe to
// re-run: most tables are replaced whole; recommendation_events, which the app also writes to directly, only gets
// the rows it is missing. ClickHouse pulls the rows itself through its postgresql() table function; nothing streams
// through this script. It ends by checking row counts on both sides. It also creates the tables that exist only in
// ClickHouse (user_events), which the app writes to and Postgres never holds.
loadEnv();

const cfg = clickhouseConfig("http://localhost:8123")!;
const ch = (query: string) => clickhouseQuery(cfg, query);

const pg = new URL(databaseUrl());
const pgDb = decodeURIComponent(pg.pathname.slice(1));
const pgUser = decodeURIComponent(pg.username);
const pgPassword = decodeURIComponent(pg.password);
// ClickHouse runs in a container, where "localhost" is the container itself: point it at the host instead.
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const pgAddr = process.env.CLICKHOUSE_PG_ADDR
  || `${LOCAL_HOSTS.has(pg.hostname) ? "host.docker.internal" : pg.hostname}:${pg.port || 5432}`;

const lit = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
const source = (table: string) => `postgresql(${[pgAddr, pgDb, table, pgUser, pgPassword].map(lit).join(", ")})`;

type Spec =
  | { table: string; orderBy: string; partitionBy?: string; columns: string }
  /** A table with its own DDL that other writers append to: create it if needed, then add the rows it lacks by id. */
  | { table: string; ddl: string; columns: string };

// Only what analysis needs: no emails, names, free-text notes or curation documents.
const TABLES: Spec[] = [
  {
    table: "users",
    orderBy: "id",
    columns: "id, is_editorial, created_at",
  },
  {
    table: "works",
    orderBy: "(medium, id)",
    columns: `id, CAST(medium AS LowCardinality(String)) AS medium, title, creator, release_year,
      CAST(ifNull(external_source, '') AS LowCardinality(String)) AS external_source,
      CAST(metadata_status AS LowCardinality(String)) AS metadata_status, created_at`,
  },
  {
    table: "exhibitions",
    orderBy: "(owner_id, id)",
    columns: `id, owner_id, title, CAST(visibility AS LowCardinality(String)) AS visibility, is_editorial, number,
      created_at, updated_at`,
  },
  {
    table: "exhibition_items",
    orderBy: "(exhibition_id, position)",
    columns: "exhibition_id, work_id, position",
  },
  {
    table: "likes",
    orderBy: "(target_type, created_at)",
    columns: "user_id, CAST(target_type AS LowCardinality(String)) AS target_type, target_id, created_at",
  },
  {
    table: "collections",
    orderBy: "(user_id, id)",
    columns: "id, user_id, is_default, created_at",
  },
  {
    table: "collection_items",
    orderBy: "(target_type, created_at)",
    columns: "collection_id, CAST(target_type AS LowCardinality(String)) AS target_type, target_id, created_at",
  },
  {
    table: "work_requests",
    orderBy: "(status, created_at)",
    columns: `id, user_id, CAST(medium AS LowCardinality(String)) AS medium, title,
      CAST(status AS LowCardinality(String)) AS status, work_id, created_at, resolved_at, seen_at`,
  },
  {
    table: "taste_signals",
    orderBy: "(signal_type, created_at)",
    columns: `id, user_id, work_id, exhibition_id, CAST(signal_type AS LowCardinality(String)) AS signal_type,
      JSONExtract(ifNull(structured_tags, ''), 'Array(String)') AS structured_tags,
      CAST(origin AS LowCardinality(String)) AS origin, created_at`,
  },
  {
    // one row per candidate shown (EXPOSED) or added from a recommendation (ADDED); also sent live by the app
    table: "recommendation_events",
    ddl: RECOMMENDATION_EVENTS_DDL,
    columns: `id, user_id, exhibition_id, JSONExtract(seed_work_ids, 'Array(String)') AS seed_work_ids,
      candidate_work_id, score, JSONExtract(score_breakdown, 'Map(String, Nullable(Float64))') AS score_breakdown,
      CAST(model_version AS LowCardinality(String)) AS model_version,
      CAST(action AS LowCardinality(String)) AS action, created_at`,
  },
  {
    // one row per MCP tool call
    table: "agent_activity",
    orderBy: "(tool_name, created_at)",
    partitionBy: "toYYYYMM(created_at)",
    columns: `id, CAST(actor AS LowCardinality(String)) AS actor, CAST(tool_name AS LowCardinality(String)) AS tool_name,
      request_id, target_type, target_id, CAST(status AS LowCardinality(String)) AS status, duration_ms,
      safe_summary, created_at`,
  },
];

console.log(`[ch:load] postgres ${pgAddr}/${pgDb} (as seen from ClickHouse) → clickhouse ${cfg.url}/${cfg.database}`);
await ch("SELECT 1").catch((e) => {
  throw new Error(`cannot reach ClickHouse at ${cfg.url}; start it with \`npm run ch:up\`\n${e}`);
});

await ch(USER_EVENTS_DDL);

for (const t of TABLES) {
  if ("ddl" in t) {
    await ch(t.ddl);
    await ch(`INSERT INTO ${t.table} SELECT ${t.columns} FROM ${source(t.table)}
      WHERE id NOT IN (SELECT id FROM ${t.table})`);
    continue;
  }
  const partition = t.partitionBy ? `PARTITION BY ${t.partitionBy}` : "";
  await ch(`CREATE OR REPLACE TABLE ${t.table} ENGINE = MergeTree ${partition} ORDER BY ${t.orderBy}
    AS SELECT ${t.columns} FROM ${source(t.table)}`);
}

const client = new Client({ connectionString: databaseUrl() });
await client.connect();
const counts = [];
for (const t of TABLES) {
  const { rows } = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM "${t.table}"`);
  const chRows = Number((await ch(`SELECT count() FROM ${t.table} FORMAT TabSeparated`)).trim());
  counts.push({ table: t.table, postgres: rows[0].n, clickhouse: chRows, ok: rows[0].n === chRows });
}
await client.end();

console.table(counts);
if (counts.some((c) => !c.ok)) {
  console.error("[ch:load] row counts differ (rows written to Postgres during the load also cause this): re-run");
  process.exit(1);
}
const userEvents = Number((await ch("SELECT count() FROM user_events FORMAT TabSeparated")).trim());
console.log(`[ch:load] loaded ${counts.length} tables; user_events (ClickHouse only) holds ${userEvents} rows`);
