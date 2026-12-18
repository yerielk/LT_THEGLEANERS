import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { auth } from "@/lib/auth";
import { mcpOAuthEnabled } from "@/lib/deployment";

/** OAuth server metadata (RFC 8414) for the issuer /api/auth, where MCP clients such as Claude look for it. Only when MCP_OAUTH=on. */
const metadata = mcpOAuthEnabled() ? oauthProviderAuthServerMetadata(auth) : null;
export function GET(request: Request) {
  return metadata ? metadata(request) : new Response("Not found", { status: 404 });
}
