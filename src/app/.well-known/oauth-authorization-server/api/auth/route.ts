import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { auth } from "@/lib/auth";
import { mcpOAuthEnabled } from "@/lib/deployment";

/** OAuth server metadata (RFC 8414) for the issuer /api/auth, where MCP clients such as Claude look for it. Only when MCP_OAUTH=on. */
const CORS_HEADERS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS" };
const metadata = mcpOAuthEnabled() ? oauthProviderAuthServerMetadata(auth, { headers: { "Access-Control-Allow-Origin": "*" } }) : null;
export function GET(request: Request) {
  return metadata ? metadata(request) : new Response("Not found", { status: 404 });
}
export function OPTIONS() {
  return metadata ? new Response(null, { status: 204, headers: CORS_HEADERS }) : new Response("Not found", { status: 404 });
}
