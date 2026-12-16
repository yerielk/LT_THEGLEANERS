import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Runs deploy/ssm-run.sh with a fake `aws` on PATH.
// The fake records its arguments and answers send-command, get-command-invocation (statuses from FAKE_STATUSES,
// one per call, the last one repeats; MISSING means InvocationDoesNotExist) and logs get-log-events (FAKE_LOG).
// The real CLI applies --query/--output, so the fake prints the already-extracted value.
const SCRIPT = resolve(__dirname, "../deploy/ssm-run.sh");

let dir: string;
const read = (name: string) => readFileSync(join(dir, name), "utf8");
const exists = (name: string) => existsSync(join(dir, name));

function fake(name: string, body: string) {
  const path = join(dir, "bin", name);
  writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(path, 0o755);
}

function run(args: string[], env: Record<string, string>, opts: { noInstance?: boolean } = {}) {
  return spawnSync("bash", [SCRIPT, ...args], {
    encoding: "utf8",
    env: {
      NODE_ENV: "test",
      PATH: `${join(dir, "bin")}:/usr/bin:/bin`,
      HOME: dir,
      FAKE_OUT: dir,
      SSM_POLL_SECONDS: "0",
      ...(opts.noInstance ? {} : { DEPLOY_INSTANCE_ID: "i-test" }),
      ...env,
    },
  });
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ssm-run-"));
  mkdirSync(join(dir, "bin"));
  fake(
    "aws",
    [
      'echo "$*" >> "$FAKE_OUT/aws.log"',
      'case "$1 $2" in',
      '  "ssm send-command") echo c1 ;;',
      '  "ssm get-command-invocation")',
      '    read -r -a S <<< "$FAKE_STATUSES"',
      '    n=$(cat "$FAKE_OUT/calls" 2>/dev/null || echo 0)',
      '    i=$n; [ "$i" -ge "${#S[@]}" ] && i=$((${#S[@]} - 1))',
      '    echo $((n + 1)) > "$FAKE_OUT/calls"',
      '    if [ "${S[$i]}" = MISSING ]; then echo "An error occurred (InvocationDoesNotExist) when calling the GetCommandInvocation operation" >&2; exit 254; fi',
      '    echo "${S[$i]}" ;;',
      '  "logs get-log-events") echo "$FAKE_LOG" ;;',
      "esac",
    ].join("\n"),
  );
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("deploy/ssm-run.sh", () => {
  it("runs the script as ubuntu on the instance and returns 0 on Success", () => {
    const r = run(["remote-deploy.sh", "1800"], { FAKE_STATUSES: "InProgress Success" });
    expect(r.status).toBe(0);
    const log = read("aws.log");
    expect(log).toContain("--instance-ids i-test");
    expect(log).toContain("AWS-RunShellScript");
    expect(log).toContain("sudo -iu ubuntu");
    expect(log).toContain("deploy/remote-deploy.sh");
    expect(log).toContain("1800");
    expect(log).toContain("/lecta/ssm");
  });

  it("retries when the invocation does not exist yet", () => {
    expect(run(["remote-deploy.sh", "1800"], { FAKE_STATUSES: "MISSING InProgress Success" }).status).toBe(0);
  });

  it.each(["Failed", "TimedOut", "Cancelled"])("exits 1 and prints the log tail on %s", (s) => {
    const r = run(["remote-deploy.sh", "1800"], { FAKE_STATUSES: `InProgress ${s}`, FAKE_LOG: "boom at line 7" });
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).toContain("boom at line 7");
  });

  it.each([["../x.sh"], ["a;b.sh"], ["deploy.txt"], [""]])("rejects script name %j without calling aws", (name) => {
    const r = run([name, "1800"], {});
    expect(r.status).toBe(2);
    expect(exists("aws.log")).toBe(false);
  });

  it("passes IMAGE_TAG to the remote script", () => {
    const r = run(["remote-deploy.sh", "1800"], { FAKE_STATUSES: "Success", IMAGE_TAG: "abc123" });
    expect(r.status).toBe(0);
    expect(read("aws.log")).toContain("IMAGE_TAG=abc123 bash deploy/remote-deploy.sh");
  });

  it("does not set IMAGE_TAG when none is given", () => {
    run(["remote-refresh.sh", "7200"], { FAKE_STATUSES: "Success" });
    expect(read("aws.log")).not.toContain("IMAGE_TAG");
  });

  it.each([["a;b"], ["x y"], ["$(id)"]])("rejects IMAGE_TAG %j without calling aws", (tag) => {
    const r = run(["remote-deploy.sh", "1800"], { IMAGE_TAG: tag });
    expect(r.status).toBe(2);
    expect(exists("aws.log")).toBe(false);
  });

  it("rejects a non-numeric timeout", () => {
    expect(run(["remote-deploy.sh", "soon"], {}).status).toBe(2);
  });

  it("requires DEPLOY_INSTANCE_ID", () => {
    expect(run(["remote-deploy.sh", "1800"], {}, { noInstance: true }).status).toBe(2);
  });
});
