import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { checkHealth, handler } from "../infra/prod/healthcheck/index.mjs";

const URL_ = "https://example.test/api/health";
const respond = (body: string, status: number) => async () => new Response(body, { status });

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function reasonOf(p: ReturnType<typeof checkHealth>): Promise<string> {
  const r = await p;
  if (r.ok) throw new Error("expected failure");
  return r.reason;
}

describe("checkHealth", () => {
  it("passes on 200 with status ok", async () => {
    const r = await checkHealth(URL_, { fetchImpl: respond('{"status":"ok","db":true}', 200) });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.status).toBe(200);
    expect(r.ms).toBeGreaterThanOrEqual(0);
  });

  it("fails on 503 and says so", async () => {
    const reason = await reasonOf(checkHealth(URL_, { fetchImpl: respond('{"status":"degraded","db":false}', 503) }));
    expect(reason).toContain("503");
  });

  it("fails on a 502 html page with the status, not a parse error", async () => {
    const reason = await reasonOf(checkHealth(URL_, { fetchImpl: respond("<html>Bad Gateway</html>", 502) }));
    expect(reason).toContain("502");
    expect(reason).not.toContain("JSON");
  });

  it("fails on 200 when status is not ok", async () => {
    const reason = await reasonOf(checkHealth(URL_, { fetchImpl: respond('{"status":"degraded"}', 200) }));
    expect(reason).toContain("degraded");
  });

  it("fails on 200 with a body that is not JSON", async () => {
    const reason = await reasonOf(checkHealth(URL_, { fetchImpl: respond("<html>login</html>", 200) }));
    expect(reason).toContain("not JSON");
  });

  it("caps the body in the reason at 200 chars", async () => {
    const reason = await reasonOf(checkHealth(URL_, { fetchImpl: respond("x".repeat(5000), 500) }));
    expect(reason.length).toBeLessThanOrEqual(300);
  });

  it("times out when the server never answers", async () => {
    const fetchImpl = ((_u: unknown, init?: RequestInit) =>
      new Promise((_res, rej) => {
        init!.signal!.addEventListener("abort", () => rej(init!.signal!.reason));
      })) as typeof fetch;
    const reason = await reasonOf(checkHealth(URL_, { fetchImpl, timeoutMs: 50 }));
    expect(reason).toContain("timeout");
  });

  it("times out when the body never ends", async () => {
    const fetchImpl = (async (_u: unknown, init?: RequestInit) => {
      const signal = init!.signal!;
      const body = new ReadableStream({
        start(controller) {
          signal.addEventListener("abort", () => controller.error(signal.reason));
        },
      });
      return new Response(body, { status: 200 });
    }) as typeof fetch;
    const reason = await reasonOf(checkHealth(URL_, { fetchImpl, timeoutMs: 50 }));
    expect(reason).toContain("timeout");
  });

  it("fails on a connection error", async () => {
    const fetchImpl = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    const reason = await reasonOf(checkHealth(URL_, { fetchImpl }));
    expect(reason).toContain("fetch failed");
  });
});

describe("handler", () => {
  it("handler refuses to run without HEALTH_URL", async () => {
    vi.stubEnv("HEALTH_URL", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(handler()).rejects.toThrow(/HEALTH_URL/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("handler throws with the reason when the check fails", async () => {
    vi.stubEnv("HEALTH_URL", URL_);
    vi.stubGlobal("fetch", respond('{"status":"degraded"}', 503));
    const err = await handler().catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message.startsWith("healthcheck failed: ")).toBe(true);
    expect((err as Error).message).toContain("503");
    expect(console.error).toHaveBeenCalledTimes(1);
  });

  it("handler returns status and time when healthy", async () => {
    vi.stubEnv("HEALTH_URL", URL_);
    vi.stubGlobal("fetch", respond('{"status":"ok"}', 200));
    const r = await handler();
    expect(r.status).toBe(200);
    expect(r.ms).toBeGreaterThanOrEqual(0);
    expect(console.log).toHaveBeenCalledTimes(1);
  });
});
