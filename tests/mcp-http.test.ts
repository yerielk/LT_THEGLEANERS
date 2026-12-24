import http from "node:http";
import type { AddressInfo } from "node:net";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { answer } from "../mcp/http";
import { buildServer } from "../mcp/tools";
import { ANONYMOUS } from "../src/lib/services/actor";

const META = "io.modelcontextprotocol/";
const message = (method: string, params: Record<string, unknown> = {}) => JSON.stringify({
  jsonrpc: "2.0", id: 1, method,
  params: { ...params, _meta: { [`${META}protocolVersion`]: "2026-07-28", [`${META}clientInfo`]: { name: "test", version: "1" }, [`${META}clientCapabilities`]: {} } },
});
const LISTEN = message("subscriptions/listen", { notifications: { toolsListChanged: true } });

let server: http.Server | undefined;
afterEach(() => { server?.closeAllConnections(); server?.close(); server = undefined; });

/** A server that answers like mcp/server.ts; `before` runs between the request and its answer. */
async function start(before: () => Promise<void> = async () => {}) {
  const closed = vi.fn();
  const finished = vi.fn();
  server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    await answer(req, res, Buffer.concat(chunks), async (request, own) => {
      await before();
      const handler = createMcpHandler(() => buildServer(ANONYMOUS));
      return own({ fetch: (r) => handler.fetch(r), close: async () => { await handler.close(); closed(); } }).fetch(request);
    });
    finished();
  });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  const post = (method: string, body: string, signal?: AbortSignal) => fetch(`http://127.0.0.1:${(server!.address() as AddressInfo).port}/mcp`, {
    method: "POST", body, signal,
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2026-07-28", "mcp-method": method },
  });
  return { post, closed, finished };
}

describe("answer", () => {
  it("answers an ordinary request and closes its handler", async () => {
    const { post, closed } = await start();
    const res = await post("tools/list", message("tools/list"));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("search_works");
    await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
  });

  it("streams a subscription at once and lets go of it when the client leaves", async () => {
    const { post, closed, finished } = await start();
    const client = new AbortController();
    const res = await post("subscriptions/listen", LISTEN, client.signal);
    const first = await res.body!.getReader().read();
    expect(new TextDecoder().decode(first.value)).toContain("notifications/subscriptions/acknowledged");
    expect(closed).not.toHaveBeenCalled();
    client.abort();
    await vi.waitFor(() => expect(finished).toHaveBeenCalledTimes(1));
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it("lets go of a subscription whose client left before the answer started", async () => {
    let arrived!: () => void; let resume!: () => void;
    const request = new Promise<void>((r) => { arrived = r; });
    const held = new Promise<void>((r) => { resume = r; });
    const { post, closed, finished } = await start(() => { arrived(); return held; });
    const gone = vi.fn();
    server!.on("connection", (socket) => socket.on("close", gone));
    const client = new AbortController();
    const res = post("subscriptions/listen", LISTEN, client.signal).catch(() => null);
    await request;
    client.abort();
    await res;
    await vi.waitFor(() => expect(gone).toHaveBeenCalled());
    resume();
    await vi.waitFor(() => expect(finished).toHaveBeenCalledTimes(1));
    expect(closed).toHaveBeenCalledTimes(1);
  });
});
