/** Embeds public and editorial reasons and rebuilds one vector per work (see src/lib/services/reason-embeddings.ts). Safe to re-run. */
import { closeDb } from "../src/lib/db";
import { getEmbedder } from "../src/lib/embeddings/provider";
import { syncReasonEmbeddings } from "../src/lib/services/reason-embeddings";
import { loadEnv } from "./env";

loadEnv();
const embedder = await getEmbedder();
if (!embedder) {
  console.log("reasons:embed: no embedder configured (set LECTA_EMBEDDING_LOCAL=1 or LECTA_EMBEDDING_URL)");
} else {
  const r = await syncReasonEmbeddings(embedder);
  console.log(`reasons:embed: model ${embedder.model}, embedded ${r.embedded}, kept ${r.kept}, removed ${r.removed}, ${r.works} works with a vector`);
}
await closeDb();
