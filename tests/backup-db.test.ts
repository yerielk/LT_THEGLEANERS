import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Runs deploy/backup-db.sh with fake `docker` and `aws` on PATH.
// docker prints FAKE_DUMP and exits with FAKE_DOCKER_EXIT; aws records its arguments and copies the uploaded file.
const SCRIPT = resolve(__dirname, "../deploy/backup-db.sh");

let dir: string;
const read = (name: string) => readFileSync(join(dir, name), "utf8");
const exists = (name: string) => existsSync(join(dir, name));

function fake(name: string, body: string) {
  const path = join(dir, "bin", name);
  writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(path, 0o755);
}

function run(env: Record<string, string>) {
  return spawnSync("bash", [SCRIPT], {
    encoding: "utf8",
    env: {
      NODE_ENV: "test",
      PATH: `${join(dir, "bin")}:/usr/bin:/bin`,
      HOME: dir,
      LECTA_DIR: join(dir, "repo"),
      TMPDIR: join(dir, "tmp"),
      FAKE_OUT: dir,
      ...env,
    },
  });
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "backup-db-"));
  for (const sub of ["bin", "repo", "tmp"]) mkdirSync(join(dir, sub));
  fake("docker", `echo "$PWD :: $*" >> "$FAKE_OUT/docker.log"\nprintf '%s' "$FAKE_DUMP"\nexit "\${FAKE_DOCKER_EXIT:-0}"`);
  fake("aws", `echo "$*" >> "$FAKE_OUT/aws.log"\nif [ "$1 $2" = "s3 cp" ]; then cp "$3" "$FAKE_OUT/uploaded"; fi`);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("deploy/backup-db.sh", () => {
  it("uploads the dump under postgres/lecta-<date>.dump in the backup bucket", () => {
    const r = run({ FAKE_DUMP: "PGDMP-data" });
    expect(r.status).toBe(0);
    expect(read("aws.log")).toMatch(/^s3 cp \S+ s3:\/\/lecta-backups-478715310167\/postgres\/lecta-\d{4}-\d{2}-\d{2}\.dump/);
    expect(read("uploaded")).toBe("PGDMP-data");
  });

  it("dumps in custom format through docker compose, from the repo directory", () => {
    run({ FAKE_DUMP: "x" });
    const log = read("docker.log");
    expect(log.startsWith(`${join(dir, "repo")} :: `)).toBe(true);
    expect(log).toContain("compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres pg_dump -U lecta -Fc lecta");
  });

  it("names the file by the Korean date, not the UTC date", () => {
    run({ FAKE_DUMP: "x" });
    const kst = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    expect(read("aws.log")).toContain(`postgres/lecta-${kst}.dump`);
  });

  it("fails without uploading when pg_dump fails", () => {
    const r = run({ FAKE_DUMP: "partial", FAKE_DOCKER_EXIT: "1" });
    expect(r.status).not.toBe(0);
    expect(exists("aws.log")).toBe(false);
  });

  it("fails without uploading when the dump is empty", () => {
    const r = run({ FAKE_DUMP: "" });
    expect(r.status).not.toBe(0);
    expect(exists("aws.log")).toBe(false);
  });

  it.each([
    ["success", { FAKE_DUMP: "x" }],
    ["failure", { FAKE_DUMP: "x", FAKE_DOCKER_EXIT: "1" }],
  ])("leaves no temp dump file behind on %s", (_label, env) => {
    run(env);
    expect(readdirSync(join(dir, "tmp"))).toEqual([]);
  });
});
