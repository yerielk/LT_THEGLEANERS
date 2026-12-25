import type { MetadataRoute } from "next";
import { isLocalDeployment } from "@/lib/deployment";

// Answered per request: whether this is a deployment comes from BETTER_AUTH_URL, which the image does not have at
// build time. Cached at build, a deployment would serve the localhost answer and shut every crawler out.
export const dynamic = "force-dynamic";

/**
 * Crawlers may read the public pages (home, discover, works, curations) and nothing personal or machine-facing.
 * Link-only curations stay out of search through the noindex on their own page, since their addresses are not known
 * here. There is no sitemap on purpose: building one reads the whole curation table for every crawler that asks.
 */
export default function robots(): MetadataRoute.Robots {
  if (isLocalDeployment()) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/me", "/admin", "/agent-lab", "/oauth/", "/welcome", "/mcp", "/exhibitions/new", "/exhibitions/*/edit"],
    },
  };
}
