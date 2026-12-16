import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync, chmodSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Runs deploy/render-env.sh with a fake `aws` that prints FAKE_PARAMS (Name<TAB>Value per line) and exits with FAKE_AWS_EXIT.
const SCRIPT = resolve(__dirname, "../deploy/render-env.sh");

let dir: string;
const repo = () => join(dir, "repo");
const envPath = () => join(repo(), ".env.production");
const read = (p: string) => readFileSync(p, "utf8");

const params = (o: Record<string, string>) =>
  Object.entries(o).map(([k, v]) => `/lecta/prod/${k}\t${v}`).join("\n");

const BASE = { DOMAIN: "lecta.example.com", BETTER_AUTH_URL: "https://lecta.example.com", BETTER_AUTH_SECRET: "sec-auth", POSTGRES_PASSWORD: "pg-pass", TMDB_API_KEY: "tmdb-key" };
const BASE_FILE = "BETTER_AUTH_SECRET=sec-auth\nBETTER_AUTH_URL=https://lecta.example.com\nDOMAIN=lecta.example.com\nPOSTGRES_PASSWORD=pg-pass\nTMDB_API_KEY=tmdb-key\n";

function run(env: Record<string, string>, args: string[] = []) {
  return spawnSync("bash", [SCRIPT, ...args], {
    encoding: "utf8",
    env: { NODE_ENV: "test", PATH: `${join(dir, "bin")}:/usr/bin:/bin`, HOME: dir, LECTA_DIR: repo(), FAKE_OUT: dir, ...env },
  });
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "render-env-"));
  for (const sub of ["bin", "repo"]) mkdirSync(join(dir, sub));
  const aws = join(dir, "bin", "aws");
  writeFileSync(aws, `#!/usr/bin/env bash\necho "$*" >> "$FAKE_OUT/aws.log"\nprintf '%s\\n' "$FAKE_PARAMS"\nexit "\${FAKE_AWS_EXIT:-0}"\n`);
  chmodSync(aws, 0o755);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("deploy/render-env.sh", () => {
  it("writes NAME=value lines, sorted, readable only by the owner, and asks for decrypted values under /lecta/prod", () => {
    const r = run({ FAKE_PARAMS: params(BASE) });
    expect(r.status).toBe(0);
    expect(read(envPath())).toBe(BASE_FILE);
    expect(statSync(envPath()).mode & 0o777).toBe(0o600);
    const log = read(join(dir, "aws.log"));
    expect(log).toContain("ssm get-parameters-by-path --path /lecta/prod --with-decryption");
  });

  it("keeps the old file as .env.production.bak when the content changes", () => {
    writeFileSync(envPath(), BASE_FILE.replace("pg-pass", "old-pass"));
    const r = run({ FAKE_PARAMS: params(BASE) });
    expect(r.status).toBe(0);
    expect(read(envPath())).toBe(BASE_FILE);
    expect(read(`${envPath()}.bak`)).toContain("POSTGRES_PASSWORD=old-pass");
  });

  it("leaves the file alone when it already matches, ignoring comments, order and empty values", () => {
    const existing = "# note\nTMDB_API_KEY=tmdb-key\nLECTA_ADMIN_USER_IDS=\n" + BASE_FILE.replace("TMDB_API_KEY=tmdb-key\n", "");
    writeFileSync(envPath(), existing);
    const r = run({ FAKE_PARAMS: params(BASE) });
    expect(r.status).toBe(0);
    expect(read(envPath())).toBe(existing);
    expect(existsSync(`${envPath()}.bak`)).toBe(false);
  });

  it("--check lists only the names that differ and changes nothing", () => {
    const existing = BASE_FILE.replace("pg-pass", "old-pass").replace("tmdb-key", "old-tmdb");
    writeFileSync(envPath(), existing);
    const r = run({ FAKE_PARAMS: params(BASE) }, ["--check"]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("POSTGRES_PASSWORD");
    expect(r.stdout).toContain("TMDB_API_KEY");
    expect(r.stdout).not.toContain("DOMAIN");
    for (const secret of ["pg-pass", "old-pass", "tmdb-key", "old-tmdb", "sec-auth"]) {
      expect(r.stdout + r.stderr).not.toContain(secret);
    }
    expect(read(envPath())).toBe(existing);
    expect(existsSync(`${envPath()}.bak`)).toBe(false);
  });

  it("--check exits 0 when the file matches", () => {
    writeFileSync(envPath(), BASE_FILE);
    expect(run({ FAKE_PARAMS: params(BASE) }, ["--check"]).status).toBe(0);
  });

  it("treats a parameter that is not set as an empty variable", () => {
    writeFileSync(envPath(), BASE_FILE + "LECTA_ADMIN_USER_IDS=\n");
    expect(run({ FAKE_PARAMS: params(BASE) }, ["--check"]).status).toBe(0);
  });

  it("fails and keeps the existing file when a required parameter is missing", () => {
    writeFileSync(envPath(), "KEEP=me\n");
    const { POSTGRES_PASSWORD: _omit, ...rest } = BASE;
    const r = run({ FAKE_PARAMS: params(rest) });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("POSTGRES_PASSWORD");
    expect(read(envPath())).toBe("KEEP=me\n");
  });

  it("fails and keeps the existing file when aws fails", () => {
    writeFileSync(envPath(), "KEEP=me\n");
    const r = run({ FAKE_PARAMS: "", FAKE_AWS_EXIT: "255" });
    expect(r.status).not.toBe(0);
    expect(read(envPath())).toBe("KEEP=me\n");
  });

  it("fails when a value contains a newline", () => {
    writeFileSync(envPath(), "KEEP=me\n");
    const r = run({ FAKE_PARAMS: params({ ...BASE, TMDB_API_KEY: "line1\nline2" }) });
    expect(r.status).not.toBe(0);
    expect(read(envPath())).toBe("KEEP=me\n");
  });

  it("rejects an unknown argument", () => {
    expect(run({ FAKE_PARAMS: params(BASE) }, ["--force"]).status).toBe(2);
  });

  it.each([
    ["success", { FAKE_PARAMS: params(BASE) }],
    ["failure", { FAKE_PARAMS: "", FAKE_AWS_EXIT: "1" }],
  ])("leaves no temp file behind on %s", (_label, env) => {
    run(env);
    expect(readdirSync(repo()).filter((f) => f.startsWith(".env.production.") && f !== ".env.production.bak")).toEqual([]);
  });
});
