import { oauthProviderOpenIdConfigMetadata } from "@better-auth/oauth-provider";
import { auth } from "@/lib/auth";
import { mcpOAuthEnabled } from "@/lib/deployment";

/** OpenID configuration for the issuer /api/auth. Only when MCP_OAUTH=on. */
const metadata = mcpOAuthEnabled() ? oauthProviderOpenIdConfigMetadata(auth) : null;
export function GET(request: Request) {
  return metadata ? metadata(request) : new Response("Not found", { status: 404 });
}
