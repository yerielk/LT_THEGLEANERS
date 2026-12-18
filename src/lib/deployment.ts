/**
 * Local (dev / UAT on localhost) vs deployed (public URL). The public origin is BETTER_AUTH_URL, which a
 * deployment must set for Kakao login anyway, so it doubles as the switch for local-only conveniences.
 */
export function isLocalDeployment(): boolean {
  try {
    const host = new URL(process.env.BETTER_AUTH_URL || "http://localhost:3000").hostname;
    return host === "localhost" || host === "127.0.0.1";
  } catch {
    return false;
  }
}

/**
 * OAuth sign-in for MCP clients (Claude's custom connectors) is off unless MCP_OAUTH=on. Off, the auth setup is
 * exactly as before (no OAuth plugins), /mcp/oauth and the OAuth pages answer 404, and /mcp with personal keys
 * is unaffected. It is a switch so a problem after a deploy can be turned off without reverting code.
 */
export function mcpOAuthEnabled(): boolean {
  return process.env.MCP_OAUTH === "on";
}

/** The site's public origin, without a trailing slash. */
export function siteUrl(): string {
  return (process.env.BETTER_AUTH_URL || "http://localhost:3000").replace(/\/$/, "");
}

/**
 * The MCP endpoint that signs people in with OAuth (Claude's custom connectors). Deployed, Caddy sends /mcp* on
 * the site to the MCP server; on localhost the MCP server listens on its own port. MCP_PUBLIC_URL overrides both.
 */
export function mcpOAuthResource(): string {
  if (process.env.MCP_PUBLIC_URL) return `${process.env.MCP_PUBLIC_URL.replace(/\/$/, "")}/mcp/oauth`;
  return isLocalDeployment() ? `http://localhost:${process.env.MCP_PORT || 3333}/mcp/oauth` : `${siteUrl()}/mcp/oauth`;
}

/** Lecta user ids (users.id) allowed to open the agent lab on a deployment. */
export function adminUserIds(): string[] {
  return (process.env.LECTA_ADMIN_USER_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

/** Refuses settings that are only safe on localhost. Called when the web server starts. */
export function assertSafeConfig() {
  if (isLocalDeployment()) return;
  if (process.env.DEMO_MODE === "true") {
    throw new Error("DEMO_MODE=true is only allowed when BETTER_AUTH_URL is localhost: it lets anyone write as the shared demo user.");
  }
  if (!process.env.BETTER_AUTH_SECRET || process.env.BETTER_AUTH_SECRET.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must be set (32+ characters) on a deployment.");
  }
}
