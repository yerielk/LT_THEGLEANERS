import { createAuthClient } from "better-auth/react";
import { oauthProviderClient } from "@better-auth/oauth-provider/client";

/**
 * Browser side of Better Auth (same origin, /api/auth). oauthProviderClient carries the signed OAuth request
 * through sign-in and consent, so a person signing in for an MCP client (Claude) lands back in that flow.
 */
export const authClient = createAuthClient({ plugins: [oauthProviderClient()] });
