/**
 * Samples artwork colours for works that have none (see src/lib/services/palettes.ts).
 * Safe to re-run; `npm run palettes:extract -- 200` limits how many works one run touches.
 * Runs daily from deploy/remote-refresh.sh, not on deploy.
 */
import { closeDb } from "../src/lib/db";
import { extractPalettes } from "../src/lib/services/palettes";
import { loadEnv } from "./env";

loadEnv();
const limit = Math.max(1, Number(process.argv[2]) || 2000);
const { checked, sampled, failed } = await extractPalettes(limit);
console.log(`${checked} works without colours, ${sampled} sampled, ${failed} could not be read`);
await closeDb();
