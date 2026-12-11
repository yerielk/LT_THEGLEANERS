/**
 * Refetches the works whose cached metadata has expired (TMDB after 90 days, Kakao books after 1 day; see
 * SOURCE_POLICY in src/lib/external/types.ts). Run daily by .github/workflows/refresh-metadata.yml. Safe to re-run.
 *
 *   npm run catalog:refresh                  # up to 2000 works, oldest expiry first
 *   npm run catalog:refresh -- --limit 100
 */
import { closeDb, databaseUrl } from "../src/lib/db";
import { refreshExpiredWorks } from "../src/lib/services/external-works";
import { loadEnv } from "./env";

const args = process.argv.slice(2);
const i = args.indexOf("--limit");
const limit = i < 0 ? 2000 : Math.max(1, Math.floor(Number(args[i + 1])) || 2000);
loadEnv();

const url = new URL(databaseUrl());
const started = Date.now();
const { refreshed, failed } = await refreshExpiredWorks({ limit });
// a work its source no longer answers for stays as it was and is tried again next run: not a failure of the job
console.log(`[catalog:refresh] postgres://${url.hostname}:${url.port || 5432}${url.pathname}: ${refreshed} refreshed, ${failed} not answered by their source (${Math.round((Date.now() - started) / 1000)}s)`);
await closeDb();
