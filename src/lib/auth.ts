import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { jwt } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { getDb } from "./db";
import { mcpOAuthEnabled, mcpOAuthResource, siteUrl } from "./deployment";
import {
  account, jwks, oauthAccessToken, oauthClient, oauthClientAssertion, oauthClientResource, oauthConsent, oauthRefreshToken,
  oauthResource, session, user, verification,
} from "./schema";

/**
 * Kakao login via Better Auth. Kakao only releases the email to business-verified apps, and asking for the
 * account_email scope without that permission fails the login (KOE205), so we ask for nickname and profile
 * image only. Better Auth needs an email, so users without one get a non-deliverable placeholder.
 * Set KAKAO_REQUEST_EMAIL=true once the Kakao app is allowed to request it.
 */
const requestEmail = process.env.KAKAO_REQUEST_EMAIL === "true";

export const auth = betterAuth({
  baseURL: siteUrl(),
  secret: process.env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(getDb(), {
    provider: "pg",
    schema: {
      user, session, account, verification, jwks,
      oauthClient, oauthResource, oauthClientResource, oauthRefreshToken, oauthAccessToken, oauthConsent, oauthClientAssertion,
    },
  }),
  // the OAuth provider issues its own tokens; the JWT plugin's session-token endpoint is not needed
  ...(mcpOAuthEnabled() ? { disabledPaths: ["/token"] } : {}),
  socialProviders: {
    kakao: {
      clientId: process.env.KAKAO_CLIENT_ID ?? "",
      clientSecret: process.env.KAKAO_CLIENT_SECRET || undefined,
      disableDefaultScope: true,
      scope: requestEmail ? ["profile_nickname", "profile_image", "account_email"] : ["profile_nickname", "profile_image"],
      mapProfileToUser: (profile) =>
        profile.kakao_account?.email ? {} : { email: `kakao_${profile.id}@users.lecta.invalid`, emailVerified: false },
    },
  },
  plugins: [
    ...(mcpOAuthEnabled() ? mcpOAuthPlugins() : []),
    nextCookies(),
  ],
});

/**
 * Lecta as an OAuth server for MCP clients, so Claude's custom connector can sign a person in (Kakao, then a
 * consent page) instead of asking for a personal key. Tokens are bound to the MCP OAuth endpoint (/mcp/oauth).
 * Claude registers itself: dynamic client registration, or a Client ID Metadata Document (cimd).
 * Only when MCP_OAUTH=on (see mcpOAuthEnabled).
 */
function mcpOAuthPlugins() {
  return [
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      loginPage: "/oauth/login",
      consentPage: "/oauth/consent",
      resource: mcpOAuthResource(),
      scopes: ["openid", "profile", "offline_access"],
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      clientRegistrationDefaultApplicationType: "infer",
    }),
    cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
  ];
}
