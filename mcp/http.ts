import type http from "node:http";

/** What createMcpHandler returns, as far as this file needs it. */
export interface ClosableHandler {
  fetch(request: Request): Promise<Response>;
  close(): Promise<void>;
}

function toRequest(req: http.IncomingMessage, body: Buffer, signal: AbortSignal): Request {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
    else if (v !== undefined) headers.set(k, v);
  }
  const url = `http://${req.headers.host ?? "localhost"}${req.url ?? "/"}`;
  const hasBody = req.method !== "GET" && req.method !== "HEAD" && body.length > 0;
  return new Request(url, { method: req.method, headers, body: hasBody ? new Uint8Array(body) : undefined, signal });
}

async function send(res: http.ServerResponse, response: Response) {
  res.statusCode = response.status;
  response.headers.forEach((v, k) => res.setHeader(k, v));
  if (!response.body) return res.end();
  const reader = response.body.getReader();
  res.on("close", () => reader.cancel().catch(() => {}));
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    res.write(value);
  }
  res.end();
}

/**
 * Answers one request with a per-request MCP handler, which `respond` registers through `own`. The answer is streamed,
 * never collected first: a subscriptions/listen stream has no end, so waiting for the whole answer would hang and keep
 * its memory until the process dies. The handler is closed when the answer ends or the client goes away, whichever is first.
 */
export async function answer(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  body: Buffer,
  respond: (request: Request, own: <T extends ClosableHandler>(handler: T) => T) => Promise<Response>,
) {
  // the client can leave before there is an answer to cancel, so the request itself carries the signal
  const gone = new AbortController();
  res.on("close", () => gone.abort());
  if (res.closed || req.socket.destroyed) gone.abort();
  const owned: ClosableHandler[] = [];
  try {
    await send(res, await respond(toRequest(req, body, gone.signal), (handler) => { owned.push(handler); return handler; }));
  } finally {
    await Promise.all(owned.map((handler) => handler.close()));
  }
}
