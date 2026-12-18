import { serializeSignedCookie } from "better-call";
import { auth } from "@/lib/auth";
import { DEMO_USER } from "@/lib/data/catalog";
import { isLocalDeployment, mcpOAuthEnabled, siteUrl } from "@/lib/deployment";

/** Parameters the OAuth server adds when it signs a request; the rest is the app's original authorize request. */
const SIGNING = new Set(["sig", "exp", "ba_iat", "ba_param"]);

/**
 * Localhost only: signs in as the seeded demo user and resumes the authorize request, so the OAuth flow can be
 * tried with a real MCP client (Claude Code) where Kakao login is not set up. Deployed, this answers 404.
 */
export async function GET(request: Request) {
  if (!isLocalDeployment() || !mcpOAuthEnabled()) return new Response("Not found", { status: 404 });
  const ctx = await auth.$context;
  const session = await ctx.internalAdapter.createSession(DEMO_USER.id);
  const cookie = await serializeSignedCookie(ctx.authCookies.sessionToken.name, session.token, ctx.secret, {
    path: "/", httpOnly: true, sameSite: "lax", maxAge: 60 * 60 * 24,
  });
  const original = new URLSearchParams();
  new URL(request.url).searchParams.forEach((value, key) => { if (!SIGNING.has(key)) original.append(key, value); });
  return new Response(null, {
    status: 302,
    headers: { location: `${siteUrl()}/api/auth/oauth2/authorize?${original.toString()}`, "set-cookie": cookie },
  });
}
