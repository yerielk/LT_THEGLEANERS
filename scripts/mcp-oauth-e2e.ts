/**
 * End-to-end check of OAuth sign-in for MCP clients (what Claude's custom connector does), against the running
 * web app (:3000) and MCP server (:3333): register a client, sign in, consent, trade the code (PKCE) for a token,
 * use the tools on /mcp/oauth, refresh the token. Kakao cannot run headless, so a session is made directly
 * for a throwaway user, which is deleted at the end.
 *
 *   npm run dev & npm run mcp:dev & npx tsx scripts/mcp-oauth-e2e.ts
 */
import { createHash, randomBytes } from "node:crypto";
import { serializeSignedCookie } from "better-call";
import { eq } from "drizzle-orm";
import { loadEnv } from "./env";

loadEnv();
const WEB = process.env.E2E_WEB_URL || "http://localhost:3000";
const MCP = process.env.E2E_MCP_URL || "http://localhost:3333";
const REDIRECT = "http://localhost:9/callback";

let failures = 0;
const check = (ok: boolean, label: string, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? "✓" : "✗"} ${label}${detail ? `: ${detail}` : ""}`);
};
const b64url = (buf: Buffer) => buf.toString("base64url");
/** Where an authorize step sends the browser: a 302 for a browser, or {redirect, url} JSON for fetch clients. */
async function nextUrl(res: Response): Promise<string> {
  const location = res.headers.get("location");
  if (location) return location;
  try { return ((await res.json()) as { url?: string }).url ?? ""; } catch { return ""; }
}

async function mcpCall(token: string | null, method: string, params: Record<string, unknown> = {}) {
  const res = await fetch(`${MCP}/mcp/oauth`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const text = await res.text();
  const line = text.split("\n").filter((l) => l.startsWith("data:")).at(-1);
  let json: { result?: { tools?: { name: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean } } | null = null;
  try { json = JSON.parse(line ? line.slice(5) : text); } catch { /* not JSON, e.g. a 401 */ }
  return { status: res.status, headers: res.headers, json };
}

async function main() {
  const { auth } = await import("../src/lib/auth");
  const { getDb, closeDb } = await import("../src/lib/db");
  const { exhibitions, oauthClient, tasteSignals, user } = await import("../src/lib/schema");
  const { mcpOAuthResource } = await import("../src/lib/deployment");
  const ctx = await auth.$context;
  const resource = mcpOAuthResource();
  const email = "mcp-oauth-e2e@users.lecta.invalid";

  const cleanUp = async () => {
    await getDb().delete(oauthClient).where(eq(oauthClient.name, "OAuth e2e"));
    const [old] = await getDb().select({ id: user.id }).from(user).where(eq(user.email, email));
    if (!old) return;
    await getDb().delete(tasteSignals).where(eq(tasteSignals.userId, old.id));
    await getDb().delete(exhibitions).where(eq(exhibitions.ownerId, old.id));
    await getDb().delete(user).where(eq(user.id, old.id));
  };
  await cleanUp();
  const [person] = await getDb().insert(user).values({ id: `u_oauth_e2e_${randomBytes(4).toString("hex")}`, name: "OAuth 점검", email }).returning();
  const session = await ctx.internalAdapter.createSession(person.id);
  const cookie = (await serializeSignedCookie(ctx.authCookies.sessionToken.name, session.token, ctx.secret)).split(";")[0];

  try {
    console.log("discovery");
    const noToken = await mcpCall(null, "tools/list");
    const challenge = noToken.headers.get("www-authenticate") ?? "";
    check(noToken.status === 401 && challenge.includes("resource_metadata="), "no token: 401 with a resource_metadata challenge");
    const prm = await (await fetch(challenge.match(/resource_metadata="([^"]+)"/)?.[1] ?? "")).json();
    check(prm.resource === resource, "protected resource metadata names /mcp/oauth", prm.resource);
    const issuer = prm.authorization_servers?.[0];
    const asUrl = new URL(issuer);
    const meta = await (await fetch(`${asUrl.origin}/.well-known/oauth-authorization-server${asUrl.pathname}`)).json();
    check(meta.issuer === issuer && !!meta.registration_endpoint, "authorization server metadata", meta.issuer);

    console.log("register (dynamic client registration, as Claude does)");
    const reg = await fetch(meta.registration_endpoint, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "OAuth e2e", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }),
    });
    const client = await reg.json();
    check(reg.ok && !!client.client_id, "client registered", reg.ok ? client.client_id : JSON.stringify(client));

    console.log("authorize, consent");
    const verifier = b64url(randomBytes(32));
    const authorize = new URL(meta.authorization_endpoint);
    Object.entries({
      response_type: "code", client_id: client.client_id, redirect_uri: REDIRECT, scope: "openid profile offline_access",
      state: "e2e-state", code_challenge: b64url(createHash("sha256").update(verifier).digest()), code_challenge_method: "S256", resource,
    }).forEach(([k, v]) => authorize.searchParams.set(k, v));

    const signedOut = await nextUrl(await fetch(authorize, { redirect: "manual" }));
    check(signedOut.includes("/oauth/login") && signedOut.includes("sig="), "signed out: sent to /oauth/login with a signed request");

    const consentUrl = new URL(await nextUrl(await fetch(authorize, { redirect: "manual", headers: { cookie } })), WEB);
    check(consentUrl.pathname === "/oauth/consent", "signed in: sent to /oauth/consent", consentUrl.pathname);
    const page = await (await fetch(consentUrl, { headers: { cookie } })).text();
    check(page.includes("Allow access") && page.includes("OAuth e2e"), "consent page names the app");

    const consent = await fetch(`${WEB}/api/auth/oauth2/consent`, {
      method: "POST", headers: { "content-type": "application/json", cookie, origin: WEB },
      body: JSON.stringify({ accept: true, oauth_query: consentUrl.search.slice(1) }),
    });
    const consentBody = await consent.json();
    const back = new URL(consentBody.url ?? "http://x/");
    const code = back.searchParams.get("code");
    check(!!code && back.searchParams.get("state") === "e2e-state", "consent: code returned to the app", code ? "" : JSON.stringify(consentBody));

    console.log("token");
    const tokenRes = await fetch(meta.token_endpoint, {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code: code ?? "", redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: verifier, resource }),
    });
    const tokens = await tokenRes.json();
    check(tokenRes.ok && !!tokens.access_token && !!tokens.refresh_token, "access and refresh token", tokenRes.ok ? `expires in ${tokens.expires_in}s` : JSON.stringify(tokens));

    console.log("tools on /mcp/oauth");
    const list = await mcpCall(tokens.access_token, "tools/list");
    check(list.status === 200 && (list.json?.result?.tools?.length ?? 0) === 17, "tools/list with the token", `${list.json?.result?.tools?.length ?? 0} tools`);
    const lib = await mcpCall(tokens.access_token, "tools/call", { name: "get_my_library", arguments: {} });
    const ok = (r: Awaited<ReturnType<typeof mcpCall>>) => !!r.json?.result?.structuredContent && !r.json.result.isError && !r.json.result.structuredContent.error;
    check(ok(lib) && Array.isArray(lib.json?.result?.structuredContent?.shelves), "get_my_library acts as the signed-in person");
    const unapproved = await mcpCall(tokens.access_token, "tools/call", { name: "create_exhibition_draft", arguments: { title: "x", workIds: ["w_book_stoner", "w_film_burning"], approvedByHuman: false } });
    check((unapproved.json?.result?.structuredContent?.error as { code?: string } | undefined)?.code === "FORBIDDEN", "writes still need approvedByHuman");
    const draft = await mcpCall(tokens.access_token, "tools/call", { name: "create_exhibition_draft", arguments: { title: "OAuth 점검", workIds: ["w_book_stoner", "w_film_burning"], approvedByHuman: true } });
    check(ok(draft), "approved write works", String((draft.json?.result?.structuredContent as { exhibitionId?: string } | undefined)?.exhibitionId ?? ""));
    const forged = await mcpCall(`${tokens.access_token}x`, "tools/list");
    check(forged.status === 401, "a tampered token is refused");

    console.log("refresh");
    const refreshRes = await fetch(meta.token_endpoint, {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.refresh_token ?? "", client_id: client.client_id, resource }),
    });
    const refreshed = await refreshRes.json();
    check(refreshRes.ok && !!refreshed.access_token, "refresh token gives a new access token");
    check((await mcpCall(refreshed.access_token, "tools/list")).status === 200, "the new access token works");
  } finally {
    await cleanUp();
    await closeDb();
  }
  console.log(failures ? `\n[mcp-oauth-e2e] FAIL: ${failures} check(s)` : "\n[mcp-oauth-e2e] PASS");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
