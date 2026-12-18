import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { auth } from "@/lib/auth";
import { mcpOAuthEnabled } from "@/lib/deployment";

/** The same metadata at the root, for clients that look there instead of under the issuer path. Only when MCP_OAUTH=on. */
const metadata = mcpOAuthEnabled() ? oauthProviderAuthServerMetadata(auth) : null;
export function GET(request: Request) {
  return metadata ? metadata(request) : new Response("Not found", { status: 404 });
}
