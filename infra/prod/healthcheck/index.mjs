// Lambda health check for the site. No dependencies; uses the built-in fetch (Node.js 24).

const BODY_LIMIT = 200;

export async function checkHealth(url, opts = {}) {
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const timeoutMs = opts.timeoutMs ?? 10000;
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const fail = (reason) => ({ ok: false, reason, ms: elapsed() });

  try {
    // One signal covers both the request and reading the body.
    const signal = AbortSignal.timeout(timeoutMs);
    const res = await fetchImpl(url, { signal });
    const text = await res.text();

    if (res.status !== 200) {
      return fail(`HTTP ${res.status}: ${text.slice(0, BODY_LIMIT)}`);
    }

    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      return fail(`HTTP 200 but body is not JSON: ${text.slice(0, BODY_LIMIT)}`);
    }

    const status = parsed?.status;
    if (status !== "ok") {
      return fail(`HTTP 200 but status is ${JSON.stringify(status)}`);
    }
    return { ok: true, status: res.status, ms: elapsed() };
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      return fail(`timeout after ${timeoutMs}ms`);
    }
    return fail(error instanceof Error ? error.message : String(error));
  }
}

export async function handler() {
  const url = process.env.HEALTH_URL;
  if (!url) {
    throw new Error("HEALTH_URL is not set");
  }
  const result = await checkHealth(url);
  if (result.ok) {
    console.log(JSON.stringify({ ok: true, status: result.status, ms: result.ms }));
    return { status: result.status, ms: result.ms };
  }
  console.error(JSON.stringify({ ok: false, reason: result.reason, ms: result.ms }));
  throw new Error(`healthcheck failed: ${result.reason}`);
}
