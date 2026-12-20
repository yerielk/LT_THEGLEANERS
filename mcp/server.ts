/**
 * Lecta MCP server — standalone Node process, Streamable HTTP at http://127.0.0.1:3333/mcp.
 * Uses the same PostgreSQL database and service layer as the Next.js app (src/lib/*).
 */
// Must stay the first import: src/lib/auth and src/lib/db read env while they load.
import "../scripts/load-env";
import http from "node:http";
import { sql } from "drizzle-orm";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { requireMcpAuth } from "@better-auth/mcp";
import { buildServer, TOOL_NAMES } from "./tools";
import { agentActorFromAuthHeader } from "../src/lib/services/actor";
import { closeDb, getDb } from "../src/lib/db";
import { clientIp, hit } from "../src/lib/rate-limit";
import { auth } from "../src/lib/auth";
import { mcpOAuthEnabled, mcpOAuthResource, siteUrl } from "../src/lib/deployment";
import { agentActorForUser } from "../src/lib/services/actor";

const PORT = Number(process.env.MCP_PORT || 3333);
const HOST = process.env.MCP_HOST || "127.0.0.1";

// The caller's key is looked up in the database (async), so each request gets its own stateless handler.
async function handlerFor(authorization: string | undefined, ip: string) {
  const actor = await agentActorFromAuthHeader(authorization);
  return createMcpHandler(() => buildServer(actor, { clientIp: ip }), { onerror: (e) => console.error("[mcp] error:", e.message) });
}

/**
 * /mcp/oauth: the same tools for a person signed in with OAuth (Claude's custom connector). Without a valid token
 * the answer is a 401 whose WWW-Authenticate header points to the protected-resource metadata, which is how the
 * client knows to open Lecta's sign-in. The token's subject is the Lecta user; it acts like a personal key, so
 * writes still need approvedByHuman.
 */
function oauthHandlerFor(ip: string) {
  const resource = mcpOAuthResource();
  const resourceUrl = new URL(resource);
  const metadataUrl = `${resourceUrl.origin}/.well-known/oauth-protected-resource${resourceUrl.pathname.replace(/\/$/, "")}`;
  return requireMcpAuth(auth, async (request, claims) => {
    const actor = claims.sub ? await agentActorForUser(claims.sub) : null;
    if (!actor) {
      return new Response(JSON.stringify({ error: "invalid_token" }), {
        status: 401,
        headers: {
          "content-type": "application/json",
          "www-authenticate": `Bearer error="invalid_token", resource_metadata="${metadataUrl}"`,
        },
      });
    }
    const handler = createMcpHandler(() => buildServer(actor, { clientIp: ip }), { onerror: (e) => console.error("[mcp] error:", e.message) });
    try {
      // read the whole answer before closing the per-request handler
      const response = await handler.fetch(request);
      return new Response(await response.arrayBuffer(), { status: response.status, headers: response.headers });
    } finally {
      await handler.close();
    }
  }, { resource });
}

/** RFC 9728 metadata for /mcp/oauth: where to sign in for it. */
function protectedResourceMetadata() {
  return {
    resource: mcpOAuthResource(),
    authorization_servers: [`${siteUrl()}/api/auth`],
    scopes_supported: ["openid", "profile", "offline_access"],
    bearer_methods_supported: ["header"],
    resource_name: "Lecta",
  };
}

function toRequest(req: http.IncomingMessage, body: Buffer): Request {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
    else if (v !== undefined) headers.set(k, v);
  }
  const xfp = req.headers["x-forwarded-proto"];
  const rawProto = (Array.isArray(xfp) ? xfp[0] : xfp)?.split(",")[0]?.trim();
  const proto = rawProto === "https" || rawProto === "http" ? rawProto : "http";
  const url = `${proto}://${req.headers.host ?? `${HOST}:${PORT}`}${req.url ?? "/"}`;
  const hasBody = req.method !== "GET" && req.method !== "HEAD" && body.length > 0;
  return new Request(url, { method: req.method, headers, body: hasBody ? new Uint8Array(body) : undefined });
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

const MAX_BODY = 1024 * 1024;

const server = http.createServer(async (req, res) => {
  const path = (req.url ?? "/").split("?")[0];
  const isProtectedResourceMeta = path === "/.well-known/oauth-protected-resource/mcp/oauth" || path === "/.well-known/oauth-protected-resource";
  // CORS for local tools (MCP Inspector, the Next.js agent lab runs server-side so it does not need this)
  res.setHeader("Access-Control-Allow-Origin", isProtectedResourceMeta && mcpOAuthEnabled() ? "*" : (process.env.MCP_ALLOWED_ORIGIN || "http://localhost:6274"));
  res.setHeader("Access-Control-Allow-Headers", "content-type, authorization, mcp-session-id, mcp-protocol-version, accept");
  res.setHeader("Access-Control-Expose-Headers", "mcp-session-id, mcp-protocol-version, www-authenticate");
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }

  if (path === "/health") {
    let dbOk = false;
    try { await getDb().execute(sql`select 1`); dbOk = true; } catch { /* reported below */ }
    res.setHeader("content-type", "application/json");
    res.statusCode = dbOk ? 200 : 503;
    return res.end(JSON.stringify({ status: dbOk ? "ok" : "degraded", db: dbOk, tools: TOOL_NAMES, writes: "personal MCP key + human approval", endpoint: "/mcp" }));
  }
  const oauthPath = path === "/mcp/oauth" || path.startsWith("/.well-known/oauth-protected-resource");
  if (oauthPath && !mcpOAuthEnabled()) { res.statusCode = 404; return res.end("Not found"); }
  if (isProtectedResourceMeta) {
    res.setHeader("content-type", "application/json");
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.end(JSON.stringify(protectedResourceMetadata()));
  }
  if (path !== "/mcp" && path !== "/mcp/oauth") { res.statusCode = 404; return res.end("Not found"); }

  const xff = req.headers["x-forwarded-for"];
  const ip = clientIp(Array.isArray(xff) ? xff.join(",") : xff, req.socket.remoteAddress);
  const limited = hit(`mcp:${ip}`, 120);
  if (!limited.ok) {
    res.statusCode = 429;
    res.setHeader("retry-after", String(limited.retryAfterSeconds));
    res.setHeader("content-type", "application/json");
    return res.end(JSON.stringify({ error: { code: "RATE_LIMITED", message: "Too many requests. Try again shortly.", retryable: true } }));
  }

  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) { res.statusCode = 413; return res.end("Payload too large"); }
    chunks.push(c as Buffer);
  }
  if (path === "/mcp/oauth") {
    try {
      await send(res, await oauthHandlerFor(ip)(toRequest(req, Buffer.concat(chunks))));
    } catch (e) {
      console.error("[mcp] oauth request failed:", (e as Error).message);
      if (!res.headersSent) { res.statusCode = 500; res.end("Internal error"); }
    }
    return;
  }
  try {
    const handler = await handlerFor(req.headers.authorization, ip);
    try {
      await send(res, await handler.fetch(toRequest(req, Buffer.concat(chunks))));
    } finally {
      await handler.close();
    }
  } catch (e) {
    console.error("[mcp] request failed:", (e as Error).message);
    if (!res.headersSent) { res.statusCode = 500; res.end("Internal error"); }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[mcp] Lecta MCP server on http://${HOST}:${PORT}/mcp  (health: /health)`);
  console.log(`[mcp] tools: ${TOOL_NAMES.join(", ")}`);
  console.log("[mcp] writes need a personal MCP key (issued under My rooms) and approvedByHuman=true");
  console.log(mcpOAuthEnabled() ? `[mcp] OAuth sign-in (Claude custom connectors): ${mcpOAuthResource()}` : "[mcp] OAuth sign-in is off (set MCP_OAUTH=on to serve /mcp/oauth)");
});

for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => { server.close(); closeDb().finally(() => process.exit(0)); });
