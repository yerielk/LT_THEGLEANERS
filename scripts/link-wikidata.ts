/**
 * Matches works to Wikidata items and stores the adaptation / soundtrack links between them (work_links).
 * Works with an external id Wikidata indexes (TMDB, ISBN, MusicBrainz) are resolved in SPARQL batches; hand-entered
 * works are searched by title. Only titles, years, creators and external ids leave this machine.
 *
 *   npm run links:wikidata -- [--limit N] [--dry-run] [--rematch]
 *
 * --limit caps the hand-entered title searches (one to four requests each, the slow part); --rematch re-resolves
 * works that already have a wikidata_id; --dry-run writes nothing and still prints the summary.
 */
import { eq } from "drizzle-orm";
import { closeDb, getDb } from "../src/lib/db";
import { works } from "../src/lib/schema";
import type { Medium } from "../src/lib/media";
import { replaceWikidataLinks } from "../src/lib/services/lineage";
import { createWikidataClient, externalIdProperty, linksFromEntities, pickCandidate, type WikidataEntity } from "../src/lib/external/wikidata";
import { loadEnv } from "./env";

loadEnv();

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const dryRun = process.argv.includes("--dry-run");
const rematch = process.argv.includes("--rematch");
const limitArg = arg("--limit");
const limit = limitArg === undefined ? Infinity : Number(limitArg);
if (!(limit >= 0)) throw new Error("--limit takes a non-negative number");

const hangul = /[\u3131-\u318e\uac00-\ud7a3]/;
type Matched = "external_id" | "title_year_creator";
type Row = typeof works.$inferSelect;

const db = getDb();
const client = createWikidataClient();
const rows = (await db.select().from(works)).sort((a, b) => a.id.localeCompare(b.id));
const identity = (w: Row) => ({ medium: w.medium as Medium, title: w.title, originalTitle: w.originalTitle, creator: w.creator, releaseYear: w.releaseYear });

// 1. which works are looked up this run, and which keep what they have
const resolved = new Map<string, { qid: string; confidence: number; by: Matched }>();
const fresh = new Set<string>(); // resolved in this run (to be written)
const withProperty = rows.filter((w) => externalIdProperty(w));
const handEntered = rows.filter((w) => !w.externalId);
const skippedSources = rows.length - withProperty.length - handEntered.length;
for (const w of rows) {
  if (w.wikidataId && !rematch) resolved.set(w.id, { qid: w.wikidataId, confidence: 0, by: w.wikidataMatchedBy === "external_id" ? "external_id" : "title_year_creator" });
}

// 2. external ids
const todoExternal = withProperty.filter((w) => rematch || !w.wikidataId);
const found = await client.resolveByExternalIds(todoExternal.map((w) => ({ key: w.id, ...externalIdProperty(w)! })));
for (const w of todoExternal) {
  const qid = found.get(w.id);
  if (qid) { resolved.set(w.id, { qid, confidence: 1, by: "external_id" }); fresh.add(w.id); }
}
const byExternal = todoExternal.filter((w) => found.has(w.id)).length;

// 3. hand-entered works by title
const entityCache = new Map<string, WikidataEntity>();
async function entities(qids: string[]) {
  const need = qids.filter((q) => !entityCache.has(q));
  if (need.length) for (const [q, e] of await client.getEntities(need)) entityCache.set(q, e);
  return qids.map((q) => entityCache.get(q)).filter((e): e is WikidataEntity => !!e);
}
const todoTitle = handEntered.filter((w) => rematch || !w.wikidataId).slice(0, limit);
let byTitle = 0;
for (const [n, w] of todoTitle.entries()) {
  const queries: { text: string; language: "en" | "ko" }[] = [{ text: w.title, language: "en" }];
  if (w.originalTitle) queries.push({ text: w.originalTitle, language: "en" });
  for (const t of [w.originalTitle, w.title]) if (t && hangul.test(t)) queries.push({ text: t, language: "ko" });
  const seen = new Set<string>();
  let pick: { qid: string; confidence: number } | null = null;
  for (const q of queries) {
    const k = `${q.language}:${q.text}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const ids = await client.searchCandidates(q.text, q.language);
    if (!ids.length) continue;
    pick = pickCandidate(identity(w), await entities(ids));
    if (pick) break;
  }
  if (pick) { resolved.set(w.id, { ...pick, by: "title_year_creator" }); fresh.add(w.id); byTitle++; }
  if ((n + 1) % 20 === 0) console.log(`  searched ${n + 1}/${todoTitle.length} hand-entered works`);
}

// 4. entities of everything resolved, then the links between them
await entities([...new Set([...resolved.values()].map((r) => r.qid))]);
const all = entityCache;
const byId = new Map(rows.map((w) => [w.id, w]));
for (const [id, r] of resolved) {
  if (r.by === "external_id") r.confidence = 1;
  else if (!fresh.has(id)) r.confidence = pickCandidate(identity(byId.get(id)!), [all.get(r.qid)].filter((e): e is WikidataEntity => !!e))?.confidence ?? 0.6; // earlier run: recompute, no confidence column
}
const links = linksFromEntities(new Map([...resolved].map(([id, r]) => [id, { qid: r.qid, confidence: r.confidence }])), all);

// 5. write
const unresolved = [...todoExternal, ...todoTitle].filter((w) => !resolved.has(w.id));
let written = { inserted: 0, updated: 0, removed: 0 };
if (!dryRun) {
  for (const id of fresh) {
    const r = resolved.get(id)!;
    await db.update(works).set({ wikidataId: r.qid, wikidataMatchedBy: r.by }).where(eq(works.id, id));
  }
  if (rematch) for (const w of unresolved.filter((u) => u.wikidataId)) await db.update(works).set({ wikidataId: null, wikidataMatchedBy: null }).where(eq(works.id, w.id));
  written = await replaceWikidataLinks(links, db);
}

console.log(`${dryRun ? "[dry run, nothing written] " : ""}wikidata linking`);
console.log(`  works: ${rows.length} (${withProperty.length} with a Wikidata external id, ${handEntered.length} hand-entered, ${skippedSources} from other catalogs left alone)`);
console.log(`  already linked and kept: ${[...resolved.keys()].filter((id) => !fresh.has(id)).length}`);
console.log(`  resolved by external id: ${byExternal} of ${todoExternal.length}`);
console.log(`  resolved by title: ${byTitle} of ${todoTitle.length} searched`);
console.log(`  unresolved: ${unresolved.length}${unresolved.length ? ` (e.g. ${unresolved.slice(0, 5).map((w) => w.title).join(", ")})` : ""}`);
console.log(`  links: ${links.length}${dryRun ? "" : ` (inserted ${written.inserted}, updated ${written.updated}, removed ${written.removed})`}`);
for (const l of links.slice(0, 10)) console.log(`    ${l.fromWorkId} -> ${l.toWorkId} ${l.relation} ${l.sourceProperty} ${l.confidence}`);
await closeDb();
