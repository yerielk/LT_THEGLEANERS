import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { PGlite } from "@electric-sql/pglite";

// Runs deploy/export-events.sh with fake `docker` and `aws` on PATH.
// docker logs its arguments and prints FAKE_ROWS (or fails when the arguments mention FAKE_FAIL_TABLE);
// aws logs the destination URL and keeps each uploaded file under uploads/.
const SCRIPT = resolve(__dirname, "../deploy/export-events.sh");
const BUCKET = "s3://lecta-events-478715310167";
const TABLES = ["user_events", "recommendation_events", "agent_activity"];

let dir: string;
const read = (name: string) => readFileSync(join(dir, name), "utf8");
const exists = (name: string) => existsSync(join(dir, name));
const lines = (name: string) => read(name).split("\n").filter(Boolean);
const uploaded = (table: string, date: string) =>
  gunzipSync(readFileSync(join(dir, "uploads", `${table}__dt=${date}__part.ndjson.gz`))).toString("utf8");

function fake(name: string, body: string) {
  const path = join(dir, "bin", name);
  writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(path, 0o755);
}

function run(args: string[], env: Record<string, string> = {}) {
  return spawnSync("bash", [SCRIPT, ...args], {
    encoding: "utf8",
    env: {
      NODE_ENV: "test",
      PATH: `${join(dir, "bin")}:/usr/bin:/bin`,
      HOME: dir,
      LECTA_DIR: join(dir, "repo"),
      TMPDIR: join(dir, "tmp"),
      FAKE_OUT: dir,
      FAKE_ROWS: '{"a":1}\n',
      ...env,
    },
  });
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "export-events-"));
  for (const sub of ["bin", "repo", "tmp", "uploads"]) mkdirSync(join(dir, sub));
  fake(
    "docker",
    `echo "$*" >> "$FAKE_OUT/docker.log"
if [ -n "\${FAKE_FAIL_TABLE:-}" ] && [[ "$*" == *"$FAKE_FAIL_TABLE"* ]]; then exit 1; fi
printf '%s' "$FAKE_ROWS"`,
  );
  fake(
    "aws",
    `if [ "$1 $2" = "s3 cp" ]; then
  echo "$4" >> "$FAKE_OUT/aws.log"
  key="\${4#s3://*/}"
  cp "$3" "$FAKE_OUT/uploads/\${key//\\//__}"
fi`,
  );
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("deploy/export-events.sh", () => {
  it("exports yesterday in KST by default", () => {
    const r = run([]);
    expect(r.status).toBe(0);
    const yesterday = new Date(Date.now() + 9 * 3600e3 - 86400e3).toISOString().slice(0, 10);
    const keys = lines("aws.log");
    expect(keys).toHaveLength(3);
    for (const k of keys) expect(k).toContain(`/dt=${yesterday}/`);
  });

  it("uploads the three tables for the given date", () => {
    const r = run(["2026-12-15"]);
    expect(r.status).toBe(0);
    expect(lines("aws.log")).toEqual(TABLES.map((t) => `${BUCKET}/${t}/dt=2026-12-15/part.ndjson.gz`));
    expect(r.stdout).toContain("export-events: user_events dt=2026-12-15 1 rows");
  });

  it("rejects a malformed date before touching anything", () => {
    const r = run(["2026-12-15'; drop table x; --"]);
    expect(r.status).toBe(2);
    expect(exists("docker.log")).toBe(false);
    expect(exists("aws.log")).toBe(false);
  });

  it("rejects a date that does not exist", () => {
    const r = run(["2026-02-31"]);
    expect(r.status).toBe(2);
    expect(exists("docker.log")).toBe(false);
  });

  it("gzips the rows exactly, backslashes included", () => {
    const rows = '{"a":"x\\y"}\n{"b":1}\n';
    run(["2026-12-15"], { FAKE_ROWS: rows });
    expect(uploaded("user_events", "2026-12-15")).toBe(rows);
  });

  it("uses KST day bounds", () => {
    run(["2026-12-15"]);
    const log = lines("docker.log");
    expect(log).toHaveLength(3);
    for (const l of log) {
      expect(l).toContain("2026-12-15");
      expect(l).toContain("Asia/Seoul");
      expect(l).toContain("+ 1");
    }
  });

  it("selects exactly the KST day when Postgres runs the query in UTC", async () => {
    fake("docker", `printf '%s\\n' "\${@: -1}" >> "$FAKE_OUT/sql.log"`);
    run(["2026-12-15"]);
    const sql = lines("sql.log").find((l) => l.includes("FROM user_events"))!;
    const db = new PGlite();
    await db.exec(`SET timezone = 'UTC';
      CREATE TABLE user_events (id text, created_at timestamptz);
      INSERT INTO user_events VALUES
        ('before', '2026-12-14 14:59:59.999999+00'),
        ('first',  '2026-12-14 15:00:00+00'),
        ('last',   '2026-12-15 14:59:59.999999+00'),
        ('after',  '2026-12-15 15:00:00+00');`);
    const res = await db.query<{ row_to_json: { id: string } }>(sql);
    await db.close();
    expect(res.rows.map((r) => r.row_to_json.id)).toEqual(["first", "last"]);
  });

  it("leaves actor out of agent_activity", () => {
    run(["2026-12-15"]);
    const line = lines("docker.log").find((l) => l.includes("agent_activity"))!;
    expect(line).toContain("tool_name");
    expect(line).toContain("safe_summary");
    expect(line).not.toMatch(/\bactor\b/);
  });

  it("skips a failing table, uploads the rest, and fails", () => {
    const r = run(["2026-12-15"], { FAKE_FAIL_TABLE: "recommendation_events" });
    expect(r.status).toBe(1);
    expect(lines("aws.log")).toEqual([
      `${BUCKET}/user_events/dt=2026-12-15/part.ndjson.gz`,
      `${BUCKET}/agent_activity/dt=2026-12-15/part.ndjson.gz`,
    ]);
    expect(r.stderr).toContain("recommendation_events");
  });

  it("uploads an empty gzip for a day with no rows", () => {
    const r = run(["2026-12-15"], { FAKE_ROWS: "" });
    expect(r.status).toBe(0);
    expect(lines("aws.log")).toHaveLength(3);
    for (const t of TABLES) expect(uploaded(t, "2026-12-15")).toBe("");
  });

  it("running twice writes the same keys", () => {
    run(["2026-12-15"]);
    const first = new Set(lines("aws.log"));
    run(["2026-12-15"]);
    expect(new Set(lines("aws.log"))).toEqual(first);
  });

  it("leaves no temp files behind", () => {
    run(["2026-12-15"]);
    run(["2026-12-15"], { FAKE_FAIL_TABLE: "agent_activity" });
    expect(readdirSync(join(dir, "tmp"))).toEqual([]);
  });
});
