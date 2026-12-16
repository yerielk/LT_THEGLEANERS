import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { clickhouseConfig, clickhouseQuery } from "./clickhouse";

// Loads the S3 event export (deploy/export-events.sh) into the local ClickHouse sandbox as database lecta_prod
// (docs/clickhouse-lab.md). Steps: `aws s3 sync` into .data/lecta-events/, then rebuild each table from the
// files with file(). Safe to re-run: every table is replaced whole.
// Usage: npm run ch:load-events [-- --no-sync]   (--no-sync skips the S3 download and loads what is already in .data/)
// AWS credentials come from the environment (for example AWS_PROFILE=lecta); nothing here names a profile.
const BUCKET = process.env.EVENTS_BUCKET || "lecta-events-478715310167";
const DIR = ".data/lecta-events";
const noSync = process.argv.includes("--no-sync");

if (!noSync) {
  const sync = spawnSync("aws", ["s3", "sync", `s3://${BUCKET}/`, `${DIR}/`, "--only-show-errors"], { stdio: "inherit" });
  if (sync.error || sync.status !== 0) {
    console.error(`[ch:load-events] aws s3 sync failed${sync.error ? `: ${sync.error.message}` : ""}.`
      + " Set AWS credentials (AWS_PROFILE=lecta) or pass --no-sync to load what is already in .data/lecta-events/");
    process.exit(1);
  }
}

const cfg = { ...clickhouseConfig("http://localhost:8123")!, database: "default" };
const ch = (query: string) => clickhouseQuery(cfg, query);
await ch("SELECT 1").catch((e) => {
  throw new Error(`cannot reach ClickHouse at ${cfg.url}; start it with \`npm run ch:up\`\n${e}`);
});
await ch("CREATE DATABASE IF NOT EXISTS lecta_prod");
cfg.database = "lecta_prod";

type Spec = { table: string; orderBy: string; structure: string; columns: string };

// Same keys and conversions as scripts/clickhouse-load.ts. jsonb columns are read as String so one conversion
// serves both: nested JSON is kept as its text (input_format_json_read_objects_as_strings below). The dt=... folder
// names would be read as a hive partition column, so use_hive_partitioning is off.
const TABLES: Spec[] = [
  {
    table: "user_events",
    orderBy: "(user_id, created_at)",
    structure: `event_id UUID, user_id String, event_type String, target_type String, target_id String, actor_kind String,
      props String, created_at String`,
    columns: `event_id, user_id, CAST(event_type AS LowCardinality(String)) AS event_type,
      CAST(target_type AS LowCardinality(String)) AS target_type, target_id,
      CAST(actor_kind AS LowCardinality(String)) AS actor_kind,
      CAST(JSONExtractKeysAndValues(props, 'String') AS Map(String, String)) AS props,
      parseDateTime64BestEffort(created_at, 6, 'UTC') AS created_at`,
  },
  {
    table: "recommendation_events",
    orderBy: "(model_version, action, created_at)",
    structure: `id String, user_id Nullable(String), exhibition_id Nullable(String), seed_work_ids String,
      candidate_work_id String, score Float32, score_breakdown String, model_version String, action String,
      created_at String`,
    columns: `id, user_id, exhibition_id, JSONExtract(seed_work_ids, 'Array(String)') AS seed_work_ids,
      candidate_work_id, score, JSONExtract(score_breakdown, 'Map(String, Nullable(Float64))') AS score_breakdown,
      CAST(model_version AS LowCardinality(String)) AS model_version,
      CAST(action AS LowCardinality(String)) AS action,
      parseDateTime64BestEffort(created_at, 6, 'UTC') AS created_at`,
  },
  {
    // the export leaves out the actor column
    table: "agent_activity",
    orderBy: "(tool_name, created_at)",
    structure: `id String, tool_name String, request_id Nullable(String), target_type Nullable(String),
      target_id Nullable(String), status String, duration_ms Nullable(Int32), safe_summary Nullable(String),
      created_at String`,
    columns: `id, CAST(tool_name AS LowCardinality(String)) AS tool_name, request_id, target_type, target_id,
      CAST(status AS LowCardinality(String)) AS status, duration_ms, safe_summary,
      parseDateTime64BestEffort(created_at, 6, 'UTC') AS created_at`,
  },
];

console.log(`[ch:load-events] ${DIR} → clickhouse ${cfg.url}/${cfg.database}`);
const loaded: string[] = [];
for (const t of TABLES) {
  if (!existsSync(`${DIR}/${t.table}`)) {
    console.log(`[ch:load-events] skip ${t.table}: no ${DIR}/${t.table} (nothing exported yet)`);
    continue;
  }
  await clickhouseQuery(cfg, `CREATE OR REPLACE TABLE ${t.table} ENGINE = MergeTree PARTITION BY toYYYYMM(created_at) ORDER BY ${t.orderBy}
    AS SELECT ${t.columns}
    FROM file('lecta-events/${t.table}/dt=*/part.ndjson.gz', JSONEachRow, '${t.structure.replace(/\s+/g, " ")}')`,
  { params: { input_format_json_read_objects_as_strings: "1", use_hive_partitioning: "0" } });
  loaded.push(t.table);
}

const summary = [];
for (const table of loaded) {
  const [rows, min, max] = (await ch(`SELECT count(), min(created_at), max(created_at) FROM ${table} FORMAT TabSeparated`)).trim().split("\t");
  summary.push({ table, rows: Number(rows), min_created_at: min, max_created_at: max });
}
console.table(summary);
console.log(`[ch:load-events] loaded ${summary.length} tables into lecta_prod`);
