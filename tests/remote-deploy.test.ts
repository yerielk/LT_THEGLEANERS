import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Runs deploy/remote-deploy.sh in a temporary HOME with fake `docker`, `aws`, `git` and `sleep` on PATH.
// The fake docker keeps each image tag as a file holding an image id (pulling tag X gives id X); `compose up -d` makes
// the "deployed" id the running one; health probes fail while the running id is listed in FAKE_UNHEALTHY.
const SCRIPT = resolve(__dirname, "../deploy/remote-deploy.sh");

let dir: string;
const at = (...p: string[]) => join(dir, ...p);
const read = (...p: string[]) => readFileSync(at(...p), "utf8").trim();
const setTag = (tag: string, id: string) => { for (const n of ["web", "mcp"]) writeFileSync(at("tags", `lecta-${n}:${tag}`), id); };
const log = () => read("docker.log").split("\n");
const step = (part: string) => log().findIndex((l) => l.includes(part));

function fake(name: string, body: string) {
  writeFileSync(at("bin", name), `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(at("bin", name), 0o755);
}

function run(env: Record<string, string> = {}) {
  return spawnSync("bash", [SCRIPT], {
    encoding: "utf8",
    cwd: dir,
    env: { NODE_ENV: "test", PATH: `${at("bin")}:/usr/bin:/bin`, HOME: dir, FAKE_OUT: dir, IMAGE_TAG: "new", ...env },
  });
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "remote-deploy-"));
  for (const sub of ["bin", "tags", "LT_THEGLEANERS/deploy"]) mkdirSync(at(sub), { recursive: true });
  writeFileSync(at("LT_THEGLEANERS/deploy/render-env.sh"), "exit 0\n");
  writeFileSync(at("LT_THEGLEANERS/deploy/Caddyfile"), "x\n");
  setTag("deployed", "old");
  setTag("old", "old");
  writeFileSync(at("running"), "old");
  fake("git", "exit 0");
  fake("sleep", "exit 0");
  fake("aws", "echo password");
  fake("docker", [
    'echo "[${IMAGE_TAG:-}] $*" >> "$FAKE_OUT/docker.log"',
    't() { echo "$FAKE_OUT/tags/${1##*/}"; }',
    'case "$1" in',
    "  login) cat >/dev/null ;;",
    '  pull) echo "${2##*:}" > "$(t "$2")" ;;',
    '  tag) cp "$(t "$2")" "$(t "$3")" ;;',
    '  rmi) shift; for r in "$@"; do rm "$(t "$r")"; done ;;',
    "  image)",
    '    case "$2" in',
    '      inspect) [ -f "$(t "$3")" ] ;;',
    '      ls) for f in "$FAKE_OUT"/tags/*; do echo "478715310167.dkr.ecr.ap-northeast-2.amazonaws.com/${f##*/}"; done ;;',
    "    esac ;;",
    "  compose)",
    "    shift 5",
    '    case "$*" in',
    '      *db:setup*) exit "${FAKE_MIGRATE_EXIT:-0}" ;;',
    '      "up -d")',
    '        cat "$FAKE_OUT/tags/lecta-web:deployed" > "$FAKE_OUT/running"',
    '        [ "$(cat "$FAKE_OUT/running")" != "${FAKE_UP_FAILS:-}" ] ;;',
    '      exec*) [[ " ${FAKE_UNHEALTHY:-} " != *" $(cat "$FAKE_OUT/running") "* ]] ;;',
    "    esac ;;",
    "esac",
  ].join("\n"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("deploy/remote-deploy.sh", () => {
  it("parses", () => {
    expect(spawnSync("bash", ["-n", SCRIPT], { encoding: "utf8" })).toMatchObject({ status: 0, stderr: "" });
  });

  it("migrates with the new image before the containers change, then cleans up", () => {
    const r = run();
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect(log()[step("db:setup")]).toMatch(/^\[new\] .*run --rm -T --no-deps mcp npm run db:setup$/);
    expect(step("db:setup")).toBeLessThan(step(":new 478715310167.dkr.ecr.ap-northeast-2.amazonaws.com/lecta-web:deployed"));
    expect(step("db:setup")).toBeLessThan(log().findIndex((l) => l.endsWith(" up -d")));
    expect(read("running")).toBe("new");
    expect(step("tags:backfill")).toBeGreaterThan(step("exec -T mcp"));
    expect(readdirSync(at("tags")).sort()).toEqual(["lecta-mcp:deployed", "lecta-mcp:new", "lecta-web:deployed", "lecta-web:new"]);
  });

  it("stops at a failed migration with the old containers and the deployed tag untouched", () => {
    const r = run({ FAKE_MIGRATE_EXIT: "1" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("db:setup failed");
    expect(log().some((l) => l.endsWith(" up -d"))).toBe(false);
    expect(read("running")).toBe("old");
    expect(read("tags", "lecta-mcp:deployed")).toBe("old");
  });

  it.each([["never gets healthy", { FAKE_UNHEALTHY: "new" }], ["does not start", { FAKE_UP_FAILS: "new" }]])("goes back to the previous image when the new one %s", (_label, env) => {
    const r = run(env);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("rolled back to the previous images");
    expect(read("running")).toBe("old");
    expect(read("tags", "lecta-web:deployed")).toBe("old");
    expect(step("force-recreate caddy")).toBe(-1);
    expect(existsSync(at("LT_THEGLEANERS/.caddyfile.sha256"))).toBe(false);
  });

  it("says so when the previous image is unhealthy too, or there is none", () => {
    expect(run({ FAKE_UNHEALTHY: "new old" }).stderr).toContain("ROLLBACK FAILED");
    rmSync(at("tags"), { recursive: true });
    mkdirSync(at("tags"));
    const first = run({ FAKE_UNHEALTHY: "new" });
    expect(first.status).toBe(1);
    expect(first.stderr).toContain("no previous lecta-web image");
  });
});
