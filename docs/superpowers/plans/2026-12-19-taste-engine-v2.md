# Taste Engine v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lecta's recommender gains three data-side differentiators: Wikidata lineage across media, similarity between the reasons people wrote, and score weights learned from exposure/add logs with versioned models.

**Architecture:** One migration adds `work_links`, `reason_embeddings`, `work_reason_vectors`, `recommendation_models` and `works.wikidata_id`. Offline scripts (run by the daily refresh) fill links and vectors and fit weights; the request path (`recommend()` in `src/lib/recommendation/engine.ts`, web API, MCP) only reads tables and never loads a model. The engine gets a new feature `R`, a `lineage` list in its result, weights from the active model and records the model version on every event.

**Tech Stack:** TypeScript (Node 22+), Next.js 16, Drizzle + PostgreSQL 17 (PGlite in tests), vitest, zod, `@huggingface/transformers` (ONNX, used only by the embed job), Wikidata SPARQL + `wbgetentities`/`wbsearchentities`.

**Spec:** `docs/superpowers/specs/2026-12-19-taste-engine-v2-design.md`

## Global Constraints

- The web and MCP request path must not import `@huggingface/transformers`; only `scripts/embed-reasons.ts` through `src/lib/embeddings/provider.ts` does, via a dynamic import with a variable specifier.
- Only notes from `PUBLIC` exhibitions and editorial exhibitions (`exhibitions.is_editorial = true`) are embedded or quoted. `DRAFT`, `PRIVATE`, `UNLISTED` never are.
- No synopsis text from TMDB or Kakao goes into any embedding or external model. Wikidata gets only titles, years, creators and external ids.
- `recommend()` stays deterministic: same database and input, same result and order. Ties break by work id.
- Default weights: `S .30, W .20, C .15, R .20, D .075, N .075`. Baseline version string: `coldstart-v2`. Learned versions: `learned-v2-YYYYMMDD`.
- Every `recommendation_events` row (`EXPOSED`, `CLICKED`, `ADDED`) carries the real model version; `"unknown"` when a client did not send one.
- Wikidata requests: `User-Agent: Lecta/0.1 (+https://github.com/yerielk/LT_THEGLEANERS)`, at most one request per second. No personal email anywhere.
- Daily jobs fail soft: a failing `links:wikidata` or `reasons:embed` leaves yesterday's rows and does not stop the rest of `remote-refresh.sh`.
- Migration file naming follows drizzle-kit (`npm run db:generate`); no hand-written SQL file without a journal entry.
- Korean UI copy, hyphen (not `~`) for ranges in markdown, no em dashes in AWS names. Run `npm run design:check` after UI edits.

## Review Focus

1. A work whose Wikidata candidate has the same title and year but a different medium class (the novel "Normal People" vs the series) must not be matched to the wrong entity. Test in Task 4 (`pickCandidate` rejects wrong `instanceOf`).
2. A note longer than the model's input or containing only whitespace/punctuation must not crash the embed job or create an empty vector. Test in Task 6 (whitespace note skipped, 2,000-char note truncated to 1,000 chars before embedding).
3. When `work_reason_vectors` has rows but none of the seeds have one, `R` must be `null` for every candidate and the score must renormalise, not drop to zero. Test in Task 7.
4. An `EXPOSED` row with a `score_breakdown` missing new keys (old `coldstart-v1` rows) must still produce a sample; the fit must not throw on `null`. Test in Task 8 (`buildSamples` with `{semantic, why, theme, diversity, discovery}` only).
5. A `recommendation_models` row with a weight key missing or `active` on two rows must not break `recommend()`: missing keys take defaults, the partial unique index refuses two actives. Test in Task 2.

---

### Task 1: Schema and migration

**Files:**
- Modify: `src/lib/schema.ts`
- Create: `drizzle/0012_*.sql` and journal entry via `npm run db:generate`
- Test: `tests/schema-v2.test.ts`

**Interfaces:**
- Produces Drizzle tables, exported from `src/lib/schema.ts`:
  - `works.wikidataId: text("wikidata_id")`, `works.wikidataMatchedBy: text("wikidata_matched_by")` (values `"external_id" | "title_year_creator"`), index `works_wikidata_idx` on `wikidata_id`.
  - `workLinks` = `work_links(id text pk, from_work_id text fk works cascade, to_work_id text fk works cascade, relation text not null, source text not null, source_property text not null, confidence real not null, created_at timestamptz default now())`, unique `work_links_uq(from_work_id, to_work_id, relation)`, indexes on `from_work_id` and `to_work_id`.
  - `reasonEmbeddings` = `reason_embeddings(id text pk, work_id text fk works cascade, exhibition_id text fk exhibitions cascade, source text not null, source_id text not null, text text not null, text_hash text not null, model text not null, vector jsonb $type<number[]> not null, created_at)`, unique `reason_embeddings_uq(source_id, model)`, index on `work_id`.
  - `workReasonVectors` = `work_reason_vectors(work_id text fk works cascade, model text, vector jsonb $type<number[]> not null, reason_count integer not null, updated_at timestamptz)`, primary key `(work_id, model)`.
  - `recommendationModels` = `recommendation_models(version text pk, weights jsonb $type<Record<string, number>> not null, metrics jsonb $type<Record<string, number | null>> not null default '{}', sample_count integer not null default 0, active boolean not null default false, note text, created_at timestamptz default now())`, partial unique index `recommendation_models_active_uq on (active) where active = true`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/schema-v2.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { sql } from "drizzle-orm";
import { freshDb } from "./helpers";
import { recommendationModels, workLinks } from "../src/lib/schema";
import type { Db } from "../src/lib/db";

let db: Db;
beforeEach(async () => { db = await freshDb(); });

describe("taste engine v2 schema", () => {
  it("creates the new tables and the wikidata column", async () => {
    const tables = await db.execute(sql`select table_name from information_schema.tables where table_schema = 'public'`);
    const names = (tables.rows as { table_name: string }[]).map((r) => r.table_name);
    for (const t of ["work_links", "reason_embeddings", "work_reason_vectors", "recommendation_models"]) expect(names).toContain(t);
    const cols = await db.execute(sql`select column_name from information_schema.columns where table_name = 'works'`);
    expect((cols.rows as { column_name: string }[]).map((r) => r.column_name)).toContain("wikidata_id");
  });

  it("allows only one active model", async () => {
    await db.insert(recommendationModels).values({ version: "a", weights: { S: 1 }, active: true });
    await expect(db.insert(recommendationModels).values({ version: "b", weights: { S: 1 }, active: true })).rejects.toThrow();
  });

  it("refuses a duplicate link in the same direction", async () => {
    const row = { fromWorkId: "w_series_pachinko", toWorkId: "w_book_pachinko", relation: "BASED_ON", source: "WIKIDATA", sourceProperty: "P144", confidence: 1 };
    await db.insert(workLinks).values({ id: "wl_1", ...row });
    await expect(db.insert(workLinks).values({ id: "wl_2", ...row })).rejects.toThrow();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/schema-v2.test.ts`
Expected: FAIL (tables missing / import errors).

- [ ] **Step 3: Add the tables and columns to `src/lib/schema.ts`** following the existing style (`ts()` helper, `pgTable`, `uniqueIndex(...).where(sql\`...\`)` as `works_external_uq` does).

- [ ] **Step 4: Generate the migration**

Run: `npm run db:generate` (uses `drizzle.config.ts`; needs no live database). Rename nothing. Confirm `drizzle/meta/_journal.json` gained idx 12 and the SQL contains the four `CREATE TABLE`s and `ALTER TABLE "works" ADD COLUMN "wikidata_id"`.

- [ ] **Step 5: Run tests**

Run: `npx vitest run tests/schema-v2.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/schema.ts drizzle tests/schema-v2.test.ts
git commit -m "feat(schema): work links, reason embeddings, recommendation models"
```

---

### Task 2: Model weights and versioned events

**Files:**
- Create: `src/lib/recommendation/weights.ts`
- Create: `src/lib/services/recommendation-events.ts`
- Modify: `src/lib/recommendation/engine.ts` (weights, version, `reason` slot in breakdown)
- Modify: `src/lib/validators.ts` (`addItemSchema.modelVersion`), `src/lib/services/exhibitions.ts` (`addItem` uses it), `src/lib/services/agent-tools.ts` and `mcp/tools.ts` (`add_to_exhibition` input `modelVersion` optional, passed through)
- Modify: `src/app/works/[id]/page.tsx` (record `CLICKED`)
- Modify: `tests/recommendation.test.ts` (`coldstart-v1` → `BASELINE_VERSION`)
- Test: `tests/weights.test.ts`

**Interfaces:**
- Produces, in `src/lib/recommendation/weights.ts`:
  ```ts
  export type FeatureKey = "S" | "W" | "C" | "R" | "D" | "N";
  export type Weights = Record<FeatureKey, number>;
  export const DEFAULT_WEIGHTS: Weights = { S: 0.30, W: 0.20, C: 0.15, R: 0.20, D: 0.075, N: 0.075 };
  export const BASELINE_VERSION = "coldstart-v2";
  export interface ActiveModel { version: string; weights: Weights; }
  /** Active row or the baseline; cached 60 s per process. Missing keys take DEFAULT_WEIGHTS. */
  export async function loadActiveModel(db?: Db, opts?: { fresh?: boolean }): Promise<ActiveModel>;
  export async function saveModel(db: Db, m: { version: string; weights: Partial<Weights>; metrics?: Record<string, number | null>; sampleCount?: number; note?: string; activate: boolean }): Promise<void>;
  export function invalidateModelCache(): void;
  ```
  `saveModel` upserts by version; with `activate: true` it clears `active` on every other row in the same transaction.
- Produces, in `src/lib/services/recommendation-events.ts`:
  ```ts
  export async function recordRecommendationClick(actor: Actor, e: { exhibitionId: string; workId: string; modelVersion: string }, db?: Db): Promise<void>;
  ```
  Inserts `recommendation_events` with `action: "CLICKED"`, `seedWorkIds` = current work ids of that exhibition (empty if unreadable), `score: 0`, `scoreBreakdown: {}`. Never throws (logs `[rec-events]` warning like `recordUserEvent`).
- Engine changes other tasks rely on: `Recommendation.scoreBreakdown` becomes `{ semantic; why: number|null; theme: number|null; reason: number|null; diversity; discovery }` (`reason` is `null` until Task 7 fills it); `RecommendationResult.algorithmVersion` is `ActiveModel.version`; `recommend()` reads `loadActiveModel(db)` once per call. The exported constant `ALGORITHM_VERSION` is removed.
- `addItemSchema` gains `modelVersion: z.string().max(64).optional()`; `addItem` writes `modelVersion ?? "unknown"` on the `ADDED` row. `addWorkToExhibition`'s `AddWorkInput` gains `modelVersion?: string`.
- Work page: query params `via=recommendation&ex=<exhibitionId>&mv=<version>` → `recordRecommendationClick` (in addition to the existing `WORK_VIEWED`).

- [ ] **Step 1: Write the failing tests**

```ts
// tests/weights.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { freshDb, anon, demo } from "./helpers";
import type { Db } from "../src/lib/db";
import { recommendationEvents } from "../src/lib/schema";
import { recommend } from "../src/lib/recommendation/engine";
import { BASELINE_VERSION, DEFAULT_WEIGHTS, invalidateModelCache, loadActiveModel, saveModel } from "../src/lib/recommendation/weights";
import { createExhibition, addItem } from "../src/lib/services/exhibitions";
import { recordRecommendationClick } from "../src/lib/services/recommendation-events";

let db: Db;
beforeEach(async () => { db = await freshDb(); invalidateModelCache(); });

describe("model weights", () => {
  it("falls back to the baseline when no model is active", async () => {
    expect(await loadActiveModel(db, { fresh: true })).toEqual({ version: BASELINE_VERSION, weights: DEFAULT_WEIGHTS });
  });
  it("uses the active model's version and fills missing keys with defaults", async () => {
    await saveModel(db, { version: "learned-v2-20261219", weights: { S: 0.5, W: 0.5 }, activate: true });
    const m = await loadActiveModel(db, { fresh: true });
    expect(m.version).toBe("learned-v2-20261219");
    expect(m.weights).toEqual({ ...DEFAULT_WEIGHTS, S: 0.5, W: 0.5 });
    const r = await recommend({ exhibitionId: "ex_on_things_left_unsaid", limit: 2 }, anon, db, { log: false });
    expect(r.algorithmVersion).toBe("learned-v2-20261219");
  });
  it("activating a second model deactivates the first", async () => {
    await saveModel(db, { version: "a", weights: {}, activate: true });
    await saveModel(db, { version: "b", weights: {}, activate: true });
    expect((await loadActiveModel(db, { fresh: true })).version).toBe("b");
  });
  it("records the model version on EXPOSED, ADDED and CLICKED", async () => {
    const ex = await createExhibition({ title: "v", workIds: ["w_film_burning", "w_book_vegetarian"] }, demo, db);
    const r = await recommend({ exhibitionId: ex.id, limit: 1 }, demo, db);
    const pick = r.recommendations[0].workId;
    await addItem(ex.id, { workId: pick, fromRecommendation: true, score: 0.5, modelVersion: r.algorithmVersion }, demo, db);
    await recordRecommendationClick(demo, { exhibitionId: ex.id, workId: pick, modelVersion: r.algorithmVersion }, db);
    const rows = await db.select().from(recommendationEvents).where(eq(recommendationEvents.candidateWorkId, pick));
    expect(rows.map((x) => x.action).sort()).toEqual(["ADDED", "CLICKED", "EXPOSED"]);
    expect(new Set(rows.map((x) => x.modelVersion))).toEqual(new Set([BASELINE_VERSION]));
    expect(rows.find((x) => x.action === "CLICKED")!.seedWorkIds).toContain("w_film_burning");
  });
  it("writes 'unknown' when the client sends no version", async () => {
    const ex = await createExhibition({ title: "v", workIds: ["w_film_burning", "w_book_vegetarian"] }, demo, db);
    await addItem(ex.id, { workId: "w_album_blue", fromRecommendation: true }, demo, db);
    const [row] = await db.select().from(recommendationEvents).where(eq(recommendationEvents.action, "ADDED"));
    expect(row.modelVersion).toBe("unknown");
  });
});
```

Also change the one assertion in `tests/recommendation.test.ts` from `"coldstart-v1"` to `BASELINE_VERSION`, and `scoreBreakdown` expectations to include `reason: null` where the whole object is compared.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/weights.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `weights.ts`, `recommendation-events.ts`, and wire the engine, validators, `addItem`, agent tool, MCP input and the work page.** In the engine, replace the `WEIGHTS` constant with `model.weights`; keep the renormalisation over available parts; add `reason: null` to the breakdown; leave `R` unused until Task 7. The engine also needs the local `MEDIUM_KO` map moved to `src/lib/media.ts` as `export const MEDIUM_KO: Record<Medium, string>` (Task 3 imports it too); keep `src/components/WorkCover.tsx` exporting its own copy untouched.

- [ ] **Step 4: Run the suite**

Run: `npx vitest run tests/weights.test.ts tests/recommendation.test.ts tests/mcp-tools.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/recommendation/weights.ts src/lib/services/recommendation-events.ts src/lib/recommendation/engine.ts src/lib/validators.ts src/lib/services/exhibitions.ts src/lib/services/agent-tools.ts mcp/tools.ts "src/app/works/[id]/page.tsx" src/lib/media.ts tests/weights.test.ts tests/recommendation.test.ts
git commit -m "feat(recs): weights from the active model, model version on every event"
```

---

### Task 3: Lineage service and its surfaces

**Files:**
- Create: `src/lib/services/lineage.ts`
- Modify: `src/lib/recommendation/engine.ts` (`lineage` in result), `src/app/api/recommendations/route.ts` (no change expected; result passes through), `mcp/tools.ts` (`lineage` in `recommend_for_exhibition` and `find_related_works` data; new tool `get_work_lineage`; add to `TOOL_NAMES`)
- Create: `src/app/api/works/[id]/lineage/route.ts`
- Test: `tests/lineage.test.ts`, extend `tests/mcp-tools.test.ts`

**Interfaces:**
- Consumes: `MEDIUM_KO` from `src/lib/media.ts` (Task 2), `workLinks` table (Task 1), `getWorksByIds` from `src/lib/services/works.ts`.
- Produces, in `src/lib/services/lineage.ts`:
  ```ts
  export type LinkRelation = "BASED_ON" | "SOUNDTRACK_OF";
  export interface WorkLinkInput { fromWorkId: string; toWorkId: string; relation: LinkRelation; sourceProperty: string; confidence: number; }
  /** Makes the WIKIDATA link set equal to `links`: inserts new, updates confidence/property, deletes WIKIDATA rows not listed. Other sources untouched. */
  export async function replaceWikidataLinks(links: WorkLinkInput[], db?: Db): Promise<{ inserted: number; updated: number; removed: number }>;
  export type LineageKind = "original" | "adaptation" | "soundtrack" | "scored_work" | "sibling_adaptation";
  export interface LineageItem {
    workId: string; title: string; creator: string; medium: Medium; releaseYear: number | null; coverTone: string | null;
    artwork: WorkView["artwork"]; kind: LineageKind; relationLabel: string; viaWorkId: string; viaTitle: string; viaMedium: Medium;
    confidence: number; text: string;
  }
  /** Direct links of `workIds` in both directions plus sibling adaptations (same BASED_ON target). Excludes `workIds` themselves and `opts.exclude`. Sorted by confidence desc, then kind order (original, adaptation, soundtrack, scored_work, sibling_adaptation), then workId. */
  export async function getLineage(workIds: string[], db?: Db, opts?: { exclude?: string[]; limit?: number }): Promise<LineageItem[]>;
  ```
  Kind from a stored row `from → to`:
  - seed is `from`, relation `BASED_ON` → item `to`, kind `original`, label `원작`
  - seed is `to`, relation `BASED_ON` → item `from`, kind `adaptation`, label `각색`
  - seed is `from`, `SOUNDTRACK_OF` → item `to`, kind `scored_work`, label `이 음악이 흐르는 작품`
  - seed is `to`, `SOUNDTRACK_OF` → item `from`, kind `soundtrack`, label `사운드트랙`
  - seed `BASED_ON` X and Y `BASED_ON` X, Y ≠ seed → item Y, kind `sibling_adaptation`, label `같은 원작의 다른 각색`, `via` = seed, confidence = min of the two.
  `text` = `「{viaTitle}」({MEDIUM_KO[viaMedium]})의 {relationLabel}` for the four direct kinds; for siblings `「{viaTitle}」와 원작 「{originalTitle}」을 나눈 {MEDIUM_KO[medium]}`.
  A work reached by several paths appears once with the highest confidence path.
- Engine: `RecommendationResult.lineage: LineageItem[]` = `getLineage(seedIds, db, { exclude: [...excluded], limit: 6 })`; the `seedTitles` exclusion from the main list stays.
- REST: `GET /api/works/[id]/lineage` → `{ workId, lineage: LineageItem[] }` (404 `WORK_NOT_FOUND` via `fail`).
- MCP: `get_work_lineage({ workId })` read-only, returns `{ work_id, lineage: [{ work_id, title, medium (lowercase), creator, year, kind, relation_label, via_work_id, via_title, confidence, text }] }`; `recommend_for_exhibition` and `find_related_works` add `lineage` with the same shape.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/lineage.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { freshDb, anon } from "./helpers";
import type { Db } from "../src/lib/db";
import { getLineage, replaceWikidataLinks } from "../src/lib/services/lineage";
import { recommend } from "../src/lib/recommendation/engine";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
  await replaceWikidataLinks([
    { fromWorkId: "w_series_pachinko", toWorkId: "w_book_pachinko", relation: "BASED_ON", sourceProperty: "P144", confidence: 1 },
    { fromWorkId: "w_series_normal_people", toWorkId: "w_book_normal_people", relation: "BASED_ON", sourceProperty: "P144", confidence: 1 },
    { fromWorkId: "w_film_little_women", toWorkId: "w_book_normal_people", relation: "BASED_ON", sourceProperty: "P4969", confidence: 0.8 }, // fake sibling for the test
  ], db);
});

describe("lineage", () => {
  it("reads the original from an adaptation and the adaptation from the original", async () => {
    const fromSeries = await getLineage(["w_series_pachinko"], db);
    expect(fromSeries.map((x) => [x.workId, x.kind])).toEqual([["w_book_pachinko", "original"]]);
    expect(fromSeries[0].text).toBe("「Pachinko」(시리즈)의 원작");
    const fromBook = await getLineage(["w_book_pachinko"], db);
    expect(fromBook[0]).toMatchObject({ workId: "w_series_pachinko", kind: "adaptation", relationLabel: "각색" });
  });
  it("finds sibling adaptations through a shared original", async () => {
    const items = await getLineage(["w_series_normal_people"], db);
    const sibling = items.find((x) => x.kind === "sibling_adaptation");
    expect(sibling).toMatchObject({ workId: "w_film_little_women", viaWorkId: "w_series_normal_people", confidence: 0.8 });
    expect(sibling!.text).toContain("원작 「Normal People」");
  });
  it("excludes the seeds and explicit exclusions and respects the limit", async () => {
    const items = await getLineage(["w_series_normal_people", "w_book_normal_people"], db, { exclude: ["w_film_little_women"], limit: 5 });
    expect(items).toEqual([]);
  });
  it("replaceWikidataLinks removes links no longer listed", async () => {
    const r = await replaceWikidataLinks([{ fromWorkId: "w_series_pachinko", toWorkId: "w_book_pachinko", relation: "BASED_ON", sourceProperty: "P144", confidence: 0.9 }], db);
    expect(r).toEqual({ inserted: 0, updated: 1, removed: 2 });
    expect(await getLineage(["w_book_normal_people"], db)).toEqual([]);
  });
  it("recommend() returns lineage apart from the ranked list", async () => {
    const r = await recommend({ seedWorkIds: ["w_series_pachinko", "w_film_burning"], limit: 3 }, anon, db, { log: false });
    expect(r.lineage.map((x) => x.workId)).toEqual(["w_book_pachinko"]);
    expect(r.recommendations.map((x) => x.workId)).not.toContain("w_book_pachinko");
  });
});
```

In `tests/mcp-tools.test.ts` add: `get_work_lineage` is listed in `tools/list`; after inserting the Pachinko link, `get_work_lineage({ workId: "w_series_pachinko" })` returns one item with `work_id: "w_book_pachinko"` and `medium: "book"`; `recommend_for_exhibition` on an exhibition containing `w_series_pachinko` has `lineage[0].work_id === "w_book_pachinko"`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/lineage.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `lineage.ts`, the engine field, the REST route and the MCP tool.** Load link rows with one query (`inArray` on from or to), then one more for siblings (`BASED_ON` rows whose `to` is in the set of originals found), then `getWorksByIds` once for every id touched.

- [ ] **Step 4: Run tests**

Run: `npx vitest run tests/lineage.test.ts tests/mcp-tools.test.ts tests/recommendation.test.ts && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/services/lineage.ts src/lib/recommendation/engine.ts "src/app/api/works/[id]/lineage/route.ts" mcp/tools.ts tests/lineage.test.ts tests/mcp-tools.test.ts
git commit -m "feat(lineage): work links, lineage in recommendations, REST and MCP"
```

---

### Task 4: Wikidata client and linking script

**Files:**
- Create: `src/lib/external/wikidata.ts`
- Create: `scripts/link-wikidata.ts`
- Modify: `package.json` (script `"links:wikidata": "tsx scripts/link-wikidata.ts"`)
- Create: `tests/fixtures/wikidata/*.json` (recorded responses), `tests/wikidata.test.ts`

**Interfaces:**
- Consumes: `replaceWikidataLinks`, `WorkLinkInput` (Task 3); `works.wikidataId`, `works.wikidataMatchedBy` (Task 1); `titleKeys`, `normalize` from `src/lib/services/work-twins.ts` / `tags.ts`.
- Produces, in `src/lib/external/wikidata.ts`:
  ```ts
  export type ExternalIdProperty = "P4947" | "P4983" | "P212" | "P436" | "P4404";
  /** TMDB movie:<id> → P4947, tv:<id> → P4983, KAKAO_BOOK ISBN → P212 (hyphenated 978-x-xx-xxxxxx-x form AND bare, try both), MUSICBRAINZ ALBUM → P436, TRACK → P4404. null for other sources. */
  export function externalIdProperty(w: { externalSource: string | null; externalId: string | null; medium: string }): { property: ExternalIdProperty; values: string[] } | null;
  export interface WikidataEntity {
    id: string; labels: Record<string, string>; instanceOf: string[]; year: number | null;
    creators: string[];           // labels of P57 director, P50 author, P175 performer, P86 composer, P170 creator
    basedOn: string[];            // P144
    derivativeWorks: string[];    // P4969
    soundtracks: string[];        // P406
  }
  export interface WikidataClient {
    resolveByExternalIds(items: { key: string; property: ExternalIdProperty; values: string[] }[]): Promise<Map<string, string>>; // key → QID, SPARQL VALUES in batches of 50
    searchCandidates(label: string, language: "en" | "ko"): Promise<string[]>;      // wbsearchentities, limit 5
    getEntities(qids: string[]): Promise<Map<string, WikidataEntity>>;               // wbgetentities in batches of 50; creator labels resolved with one more wbgetentities
  }
  export function createWikidataClient(opts?: { fetch?: typeof fetch; minIntervalMs?: number; userAgent?: string }): WikidataClient;
  export const MEDIUM_CLASSES: Record<Medium, string[]>; // FILM: Q11424 film, Q24862 short film, Q202866 animated film; SERIES: Q5398426 TV series, Q1259759 miniseries, Q63952888 animated series; BOOK: Q7725634 literary work, Q8261 novel, Q47461344 written work, Q571 book, Q49084 short story, Q1279564 short story collection; ALBUM: Q482994 album, Q208569 studio album; TRACK: Q134556 single, Q7366 song, Q2188189 musical work; PERFORMANCE: Q2743 musical, Q1344 opera, Q7777570 stage play, Q25379 play; EXHIBITION: Q464980 exhibition
  /** Picks the candidate whose instanceOf intersects MEDIUM_CLASSES[work.medium] and whose year is within ±1 of work.releaseYear (when both known); among those, the one sharing a creator token (normalised, length ≥ 2) scores higher. Returns null when no candidate passes the class check or the year check. confidence: 0.9 with year + creator match, 0.75 with year only, 0.6 with creator only. */
  export function pickCandidate(work: { medium: Medium; title: string; originalTitle: string | null; creator: string; releaseYear: number | null }, candidates: WikidataEntity[]): { qid: string; confidence: number } | null;
  /** BASED_ON for each (qid, basedOn) and (derivative, qid) pair where both map to works; SOUNDTRACK_OF for (soundtrack album, qid). confidence = min of the two works' resolution confidences. Deduplicated. */
  export function linksFromEntities(resolved: Map<string, { qid: string; confidence: number }>, entities: Map<string, WikidataEntity>): WorkLinkInput[];
  ```
- Script `scripts/link-wikidata.ts`: flags `--limit <n>` (works to resolve this run, default all), `--dry-run`, `--rematch` (re-resolve works that already have `wikidata_id`). Steps: load works; split into external-id works and others; resolve; for others search `title` then `originalTitle` (en, then ko when the title has Hangul); `pickCandidate`; write `wikidata_id`/`wikidata_matched_by`; `getEntities` for every resolved QID; `linksFromEntities`; `replaceWikidataLinks` unless dry run; print `resolved/by external id/by title/unresolved/links`. Exit code 0 even when nothing resolved; non-zero only on a thrown error.

- [ ] **Step 1: Record fixtures.** With `curl` and the User-Agent above, save: SPARQL result for `P4983 = "107254"` (Pachinko TV) and `P212 = "978-1-4555-6393-2"` (Pachinko ISBN), `wbsearchentities` for "Normal People" (en), `wbgetentities` for Q104870889 (Normal People series), Q55423456 (Normal People novel), Q109277417 (Pachinko series) and Q29018373 (Pachinko novel) with props `labels|claims`, plus the creator entities. Store under `tests/fixtures/wikidata/` and build a `fakeFetch(url)` in the test that serves them by matching the request URL/body. If a QID above is wrong, record the right one and adjust the test, keeping the assertions' meaning.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/wikidata.test.ts
describe("wikidata client", () => {
  it("maps external ids to properties", () => {
    expect(externalIdProperty({ externalSource: "TMDB", externalId: "tv:107254", medium: "SERIES" })).toEqual({ property: "P4983", values: ["107254"] });
    expect(externalIdProperty({ externalSource: "KAKAO_BOOK", externalId: "9781455563937", medium: "BOOK" })!.values).toContain("978-1-4555-6393-7");
    expect(externalIdProperty({ externalSource: "Lecta editorial", externalId: null, medium: "FILM" })).toBeNull();
  });
  it("resolves by external id through SPARQL (fixture)", async () => {
    const c = createWikidataClient({ fetch: fakeFetch, minIntervalMs: 0 });
    const m = await c.resolveByExternalIds([{ key: "a", property: "P4983", values: ["107254"] }]);
    expect(m.get("a")).toMatch(/^Q\d+$/);
  });
  it("rejects a same-title candidate of another medium", () => {
    const novel = { id: "Q55423456", labels: { en: "Normal People" }, instanceOf: ["Q8261"], year: 2018, creators: ["Sally Rooney"], basedOn: [], derivativeWorks: [], soundtracks: [] };
    const series = { ...novel, id: "Q104870889", instanceOf: ["Q1259759"], year: 2020, creators: ["Lenny Abrahamson"] };
    expect(pickCandidate({ medium: "SERIES", title: "Normal People", originalTitle: null, creator: "Lenny Abrahamson, Hettie Macdonald (directors)", releaseYear: 2020 }, [novel, series]))
      .toEqual({ qid: "Q104870889", confidence: 0.9 });
    expect(pickCandidate({ medium: "BOOK", title: "Normal People", originalTitle: null, creator: "Sally Rooney", releaseYear: 2018 }, [series])).toBeNull();
  });
  it("builds BASED_ON links only when both ends are resolved works", () => {
    const resolved = new Map([["w_series_normal_people", { qid: "Q104870889", confidence: 0.9 }], ["w_book_normal_people", { qid: "Q55423456", confidence: 1 }]]);
    const entities = new Map([["Q104870889", { ...series, basedOn: ["Q55423456"] }], ["Q55423456", { ...novel, derivativeWorks: ["Q104870889", "Q999"] }]]);
    expect(linksFromEntities(resolved, entities)).toEqual([{ fromWorkId: "w_series_normal_people", toWorkId: "w_book_normal_people", relation: "BASED_ON", sourceProperty: "P144", confidence: 0.9 }]);
  });
  it("throttles to one request per interval", async () => { /* two calls with minIntervalMs: 50 → second starts ≥ 50 ms later */ });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx vitest run tests/wikidata.test.ts`
Expected: FAIL.

- [ ] **Step 4: Implement `wikidata.ts` and `scripts/link-wikidata.ts`.** SPARQL: `SELECT ?key ?item WHERE { VALUES (?key ?v) { ... } ?item wdt:P4983 ?v }` per property, `Accept: application/sparql-results+json`, POST form `query=`. Claims: read `mainsnak.datavalue.value.id` for item props, `value.time` → year for P577 (fallback P571, P580).

- [ ] **Step 5: Run tests and the script once against the real API on the local database**

Run: `npx vitest run tests/wikidata.test.ts && npm run links:wikidata -- --dry-run --limit 20`
Expected: tests PASS; the dry run prints a summary with at least the Pachinko and Normal People pairs resolved (record the printed counts in the commit message body).

- [ ] **Step 6: Commit**

```bash
git add src/lib/external/wikidata.ts scripts/link-wikidata.ts package.json tests/wikidata.test.ts tests/fixtures/wikidata
git commit -m "feat(lineage): resolve works on Wikidata and store adaptation links"
```

---

### Task 5: Embedding provider

**Files:**
- Create: `src/lib/embeddings/provider.ts`, `src/lib/embeddings/local-model.ts`
- Modify: `package.json` (dependency `@huggingface/transformers` ^3), `next.config.ts` (`serverExternalPackages` += `"@huggingface/transformers"`, `"onnxruntime-node"`), `.gitignore` (`.data/models/`)
- Test: `tests/embeddings-provider.test.ts`

**Interfaces:**
- Produces, in `src/lib/embeddings/provider.ts`:
  ```ts
  export interface Embedder { model: string; embed(texts: string[]): Promise<number[][]>; }   // unit-normalised vectors, same length each
  export const DEFAULT_LOCAL_MODEL = "Xenova/paraphrase-multilingual-MiniLM-L12-v2";
  /** LECTA_EMBEDDING_URL → HTTP embedder ({model,input} → {embeddings}); else LECTA_EMBEDDING_LOCAL=1 → local ONNX model (LECTA_EMBEDDING_MODEL, cache LECTA_MODEL_CACHE || ".data/models"); else null. */
  export async function getEmbedder(env?: NodeJS.ProcessEnv, deps?: { fetch?: typeof fetch; loadLocal?: (model: string, cacheDir: string) => Promise<Embedder> }): Promise<Embedder | null>;
  export function normalise(v: number[]): number[];
  ```
- `local-model.ts` exports `loadLocalModel(model: string, cacheDir: string): Promise<Embedder>`; it does `const mod = "@huggingface/transformers"; const { pipeline, env } = await import(mod);`, sets `env.cacheDir`, builds `pipeline("feature-extraction", model, { dtype: "q8" })` and calls it with `{ pooling: "mean", normalize: true }`, batches of 16.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/embeddings-provider.test.ts
it("returns null with no configuration", async () => { expect(await getEmbedder({})).toBeNull(); });
it("uses the HTTP endpoint and normalises", async () => {
  const fetch = async () => new Response(JSON.stringify({ embeddings: [[3, 4]] }));
  const e = (await getEmbedder({ LECTA_EMBEDDING_URL: "http://x/embed", LECTA_EMBEDDING_MODEL: "m" }, { fetch: fetch as never }))!;
  expect(e.model).toBe("m");
  expect(await e.embed(["a"])).toEqual([[0.6, 0.8]]);
});
it("fails loudly on a malformed HTTP response", async () => { /* {embeddings: [[1]]} for two inputs → rejects */ });
it("prefers HTTP over local and passes model and cache dir to the loader", async () => {
  let got: string[] = [];
  const loadLocal = async (model: string, dir: string) => { got = [model, dir]; return { model, embed: async (t: string[]) => t.map(() => [1, 0]) }; };
  const e = (await getEmbedder({ LECTA_EMBEDDING_LOCAL: "1" }, { loadLocal }))!;
  expect(e.model).toBe(DEFAULT_LOCAL_MODEL); expect(got).toEqual([DEFAULT_LOCAL_MODEL, ".data/models"]);
});
```

- [ ] **Step 2: Run tests to verify they fail** — `npx vitest run tests/embeddings-provider.test.ts`

- [ ] **Step 3: Implement; install the dependency** — `npm i @huggingface/transformers@^3`. Confirm `npm run build` still succeeds (the package must not end up in the web bundle: grep `.next/server` for `onnxruntime` and expect no hit).

- [ ] **Step 4: Run tests** — PASS, plus `npm run typecheck`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/embeddings package.json package-lock.json next.config.ts .gitignore tests/embeddings-provider.test.ts
git commit -m "feat(embeddings): HTTP or local ONNX embedder behind one interface"
```

---

### Task 6: Reason embedding job

**Files:**
- Create: `src/lib/services/reason-embeddings.ts`, `scripts/embed-reasons.ts`
- Modify: `package.json` (`"reasons:embed": "tsx scripts/embed-reasons.ts"`)
- Test: `tests/reason-embeddings.test.ts`

**Interfaces:**
- Consumes: `Embedder` (Task 5); `reasonEmbeddings`, `workReasonVectors` (Task 1).
- Produces:
  ```ts
  export type ReasonSource = "EXHIBITION_NOTE" | "EDITORIAL_REASON";
  export interface ReasonText { sourceId: string; workId: string; exhibitionId: string; source: ReasonSource; text: string; }
  export const MAX_REASON_CHARS = 1000;
  /** Notes of PUBLIC exhibitions (EXHIBITION_NOTE) and of editorial exhibitions regardless of visibility (EDITORIAL_REASON); trimmed, whitespace-only dropped, truncated to MAX_REASON_CHARS. sourceId = exhibition_items.id. */
  export async function collectReasonTexts(db?: Db): Promise<ReasonText[]>;
  export function textHash(text: string): string;   // sha256 hex of the trimmed text
  /** Embeds texts whose (sourceId, model) is missing or whose text_hash changed; deletes rows for sourceIds no longer collected (same model); then rebuilds work_reason_vectors for that model as the normalised mean. */
  export async function syncReasonEmbeddings(embedder: Embedder, db?: Db, opts?: { batchSize?: number }): Promise<{ embedded: number; kept: number; removed: number; works: number }>;
  ```
- Script: `getEmbedder()`; when null print `reasons:embed: no embedder configured (set LECTA_EMBEDDING_LOCAL=1 or LECTA_EMBEDDING_URL)` and exit 0; else run `syncReasonEmbeddings` and print the counts.

- [ ] **Step 1: Write the failing tests** using a fake embedder: `fakeEmbedder` maps a text to a 8-dim vector by hashing each word to a bucket (deterministic), normalised.

```ts
it("collects only public and editorial notes", async () => {
  // create a DRAFT exhibition for demo with a note; expect none of its sourceIds in collectReasonTexts
  // editorial seeded exhibitions have notes → expect source EDITORIAL_REASON present
});
it("skips whitespace notes and truncates long ones", async () => { /* note "   " dropped; 2000 × "가" → text.length === 1000 */ });
it("embeds once, then keeps unchanged rows and removes deleted ones", async () => {
  const a = await syncReasonEmbeddings(fakeEmbedder, db); expect(a.embedded).toBeGreaterThan(0); expect(a.removed).toBe(0);
  const b = await syncReasonEmbeddings(fakeEmbedder, db); expect(b.embedded).toBe(0); expect(b.kept).toBe(a.embedded);
  // delete one editorial item row directly → third run removed === 1
});
it("writes one unit-length mean vector per work", async () => { /* norm ≈ 1 within 1e-6; reason_count equals rows for that work */ });
```

- [ ] **Step 2: Run to verify failure** — `npx vitest run tests/reason-embeddings.test.ts`

- [ ] **Step 3: Implement** the service and script (batch inserts, one transaction per batch; rebuild vectors with a single `select` grouped in JS).

- [ ] **Step 4: Run tests** — PASS, `npm run typecheck`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/services/reason-embeddings.ts scripts/embed-reasons.ts package.json tests/reason-embeddings.test.ts
git commit -m "feat(reasons): embed public and editorial notes, keep one vector per work"
```

---

### Task 7: Reason similarity in the engine

**Files:**
- Create: `src/lib/recommendation/reason-vectors.ts`
- Modify: `src/lib/recommendation/engine.ts`
- Test: `tests/reason-similarity.test.ts`

**Interfaces:**
- Consumes: `workReasonVectors`, `reasonEmbeddings` (Task 1); `syncReasonEmbeddings` + fake embedder from Task 6's test (copy the fake into `tests/fakes/embedder.ts` and import from both tests); `Weights` (Task 2).
- Produces, in `reason-vectors.ts`:
  ```ts
  export interface ReasonVectors { model: string; byWork: Map<string, Float64Array>; }
  /** The model with the most rows in work_reason_vectors; null when the table is empty. Cached 60 s per process; opts.fresh bypasses. */
  export async function loadReasonVectors(db?: Db, opts?: { fresh?: boolean }): Promise<ReasonVectors | null>;
  export function invalidateReasonVectorCache(): void;
  export function cosineF64(a: Float64Array, b: Float64Array): number;
  /** The most similar (seed-side text, candidate-side text) pair among reason_embeddings rows of those works for `model`. */
  export async function closestReasonPair(db: Db, model: string, seedWorkIds: string[], candidateWorkId: string): Promise<{ seedWorkId: string; seedTitle: string; seedText: string; candidateText: string; similarity: number } | null>;
  ```
- Engine: feature `R` = cosine between the normalised mean of the seeds' vectors and the candidate's vector; `null` when no seed has a vector or the candidate has none. Weight `model.weights.R`. `scoreBreakdown.reason = round(R)`. For each picked recommendation with `R !== null`, call `closestReasonPair`; when `similarity >= WHY_ECHO_MIN (0.45)` push `Reason { type: "why_echo", evidenceWorkId: seedWorkId, evidenceWorkTitle: seedTitle, evidenceText: candidateText, text: \`「${cand.title}」에 남긴 "${clip(candidateText, 60)}"는 「${seedTitle}」의 "${clip(seedText, 60)}"와 닮았다\` }` as the first reason. Add `"why_echo"` to `Reason["type"]`. `why_echo` counts as a grounded reason for `confidenceLabel`.

- [ ] **Step 1: Write the failing tests**

```ts
it("R is null and weights renormalise when no vectors exist", async () => {
  const r = await recommend({ exhibitionId: EX, limit: 3 }, anon, db, { log: false });
  expect(r.recommendations.every((x) => x.scoreBreakdown.reason === null)).toBe(true);
});
it("R is null for every candidate when the seeds have no vectors even though others do", async () => {
  await syncReasonEmbeddings(fakeEmbedder, db); // editorial notes only
  // seeds: two works that appear in no editorial exhibition (pick from catalog by querying exhibition_items)
  // expect reason === null for all, and score > 0
});
it("ranks a work whose public note echoes the seed's note higher and quotes both sentences", async () => {
  await syncReasonEmbeddings(fakeEmbedder, db); invalidateReasonVectorCache();
  // seed: an editorial-exhibition work; expect at least one recommendation with reasons[0].type === "why_echo"
  // and its text to contain both 「…」 titles; evidenceText equals a real reason_embeddings.text row of that candidate
});
it("never quotes a note from a private exhibition", async () => {
  // demo creates DRAFT exhibition with a distinctive note on candidate X; sync; recommend from a seed → no why_echo with that note text
});
it("stays deterministic with vectors present", async () => { /* two runs equal */ });
```

- [ ] **Step 2: Run to verify failure.**

- [ ] **Step 3: Implement** `reason-vectors.ts` and the engine changes (load vectors once per `recommend()`; the seed mean computed once; `closestReasonPair` only for the picked `limit` works).

- [ ] **Step 4: Run** `npx vitest run tests/reason-similarity.test.ts tests/recommendation.test.ts tests/weights.test.ts tests/lineage.test.ts && npm run typecheck` → PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/recommendation/reason-vectors.ts src/lib/recommendation/engine.ts tests/reason-similarity.test.ts tests/fakes
git commit -m "feat(recs): reason similarity feature and why_echo quotes"
```

---

### Task 8: Fitting weights from the logs

**Files:**
- Create: `src/lib/recommendation/fit.ts`, `scripts/fit-weights.ts`
- Modify: `package.json` (`"weights:fit": "tsx scripts/fit-weights.ts"`)
- Test: `tests/fit-weights.test.ts`

**Interfaces:**
- Consumes: `saveModel`, `Weights`, `FeatureKey`, `DEFAULT_WEIGHTS` (Task 2).
- Produces, in `fit.ts`:
  ```ts
  export const FEATURE_OF_BREAKDOWN: Record<string, FeatureKey> = { semantic: "S", why: "W", theme: "C", reason: "R", diversity: "D", discovery: "N" };
  export interface RecEventRow { userId: string | null; exhibitionId: string | null; candidateWorkId: string; action: string; scoreBreakdown: Record<string, number | null> | string | null; modelVersion: string; createdAt: Date; }
  export interface Sample { x: Record<FeatureKey, number>; missing: Record<FeatureKey, 0 | 1>; y: 0 | 1; }
  /** One sample per EXPOSED row; y = 1 when an ADDED row with the same (userId, exhibitionId, candidateWorkId) exists within windowMs (default 24 h) after it. scoreBreakdown given as a JSON string is parsed; null/absent keys → x = 0, missing = 1. */
  export function buildSamples(rows: RecEventRow[], opts?: { windowMs?: number }): Sample[];
  export interface Fit { coef: Record<FeatureKey, number>; missingCoef: Record<FeatureKey, number>; intercept: number; }
  /** Standardises x per feature (mean/std over samples), full-batch gradient descent, defaults l2 = 0.01, lr = 0.1, iterations = 2000. Deterministic. */
  export function fitLogistic(samples: Sample[], opts?: { l2?: number; lr?: number; iterations?: number }): Fit;
  /** Negative coefficients → 0; normalise to sum 1; all zero → DEFAULT_WEIGHTS. */
  export function toWeights(fit: Fit): Weights;
  export function evaluate(samples: Sample[], fit: Fit): { logLoss: number; baselineLogLoss: number; auc: number | null; samples: number; positives: number };
  export function versionFor(date: Date): string; // learned-v2-YYYYMMDD (KST)
  ```
- Script flags: `--export-dir <dir>` (reads `<dir>/recommendation_events/dt=*/part.ndjson.gz`, snake_case keys; default: Postgres via `getDb()`), `--min-positives <n>` (default 30), `--activate`, `--version <v>`, `--since <YYYY-MM-DD>`. Prints samples, positives, coefficients, weights, log-loss vs baseline, AUC. Saves with `saveModel` (activate only when `--activate` and positives ≥ min). Exit 0 always except thrown errors; prints `not activated: N positives < M` when below.

- [ ] **Step 1: Write the failing tests** with synthetic rows: 400 exposures where `semantic` is drawn high for added ones (p(add)=0.6 when semantic > 0.6 else 0.05) and `discovery` is noise.

```ts
it("labels exposures by a later ADDED within the window", () => { /* 2 exposures, one added 1 h later, one added 30 h later → y = [1, 0] */ });
it("accepts old breakdowns without the reason key", () => { /* missing.R === 1, x.R === 0 */ });
it("parses a JSON-string breakdown from the export", () => {});
it("learns a larger weight for the feature that predicts adds", () => {
  const w = toWeights(fitLogistic(buildSamples(rows)));
  expect(w.S).toBeGreaterThan(w.N); expect(Object.values(w).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
});
it("beats the constant baseline on log-loss", () => { const e = evaluate(s, fit); expect(e.logLoss).toBeLessThan(e.baselineLogLoss); expect(e.auc).toBeGreaterThan(0.7); });
it("falls back to defaults when every coefficient is non-positive", () => {});
```

- [ ] **Step 2: Run to verify failure.** - [ ] **Step 3: Implement.** - [ ] **Step 4: Run tests + typecheck → PASS.**

- [ ] **Step 5: Commit**

```bash
git add src/lib/recommendation/fit.ts scripts/fit-weights.ts package.json tests/fit-weights.test.ts
git commit -m "feat(recs): fit score weights from exposure and add logs"
```

---

### Task 9: Surfaces, jobs and docs

**Files:**
- Modify: `src/components/RecommendationPanel.tsx` (lineage group under the grid titled "계보"; each item: title link to `/works/{id}?via=lineage`, creator, `text`; score bar gets `["reason", "이유 문장"]` after `why`; card links carry `&ex={exhibitionId}&mv={data.algorithmVersion}`; `add()` sends `modelVersion: data.algorithmVersion`)
- Modify: `src/app/works/[id]/page.tsx` (a `Lineage` `<dt>` row listing `getLineage([id])` items as links with their `relationLabel`; only when non-empty)
- Modify: `deploy/remote-refresh.sh` (after `catalog:refresh`: `links:wikidata` then `reasons:embed`, each `|| echo "<name> skipped"`), `docker-compose.prod.yml` (`mcp` service: `LECTA_EMBEDDING_LOCAL: "1"`, `LECTA_MODEL_CACHE: /app/.data/models`, volume `model-cache:/app/.data/models`; declare `model-cache` under `volumes`)
- Modify: `docs/clickhouse-lab.md` ("알려진 한계": replace the CLICKED and hardcoded-version items with the new behaviour), `README.md` (Recommendation row: `coldstart-v2` + learned weights, lineage, reason echo; new scripts), `docs/deploy.md` (daily job additions, first-run model download, memory note)
- Create: `docs/taste-engine-v2.md` (operations: what each table holds, how to run the three scripts, how to activate a model, how to read `why_echo`, privacy rules, limits)
- Test: `npm run design:check`, `npm run build`, existing tests

- [ ] **Step 1: Make the UI and config edits.** Keep the panel's existing markup style (no boxed cards). Lineage items render only when `data.lineage.length > 0`.

- [ ] **Step 2: Verify**

Run: `npm run design:check && npm run typecheck && npx vitest run && npm run build`
Expected: all PASS; build output lists `/api/works/[id]/lineage`.

- [ ] **Step 3: Write the docs** listed above.

- [ ] **Step 4: Commit**

```bash
git add src/components/RecommendationPanel.tsx "src/app/works/[id]/page.tsx" deploy/remote-refresh.sh docker-compose.prod.yml docs README.md
git commit -m "feat(recs): show lineage and reason echoes, run the new jobs daily, document"
```

---

### Task 10: Local end-to-end and persona rounds (orchestrator)

- [ ] **Step 1: Bring up the stack.** `npm run db:up && npm run db:setup && npm run links:wikidata && LECTA_EMBEDDING_LOCAL=1 npm run reasons:embed`, then seed synthetic events (a small script run inline: 300 `recommend()` calls with `log: true` on editorial exhibitions plus `addItem` for the top pick in 20% of them), `npm run weights:fit -- --activate`, then `DEMO_MODE=true npm run dev` and `npm run mcp:dev`.
- [ ] **Step 2: Persona round 1.** Dispatch three subagents in parallel, each with a persona, the REST/MCP endpoints and a task script; they must use the running services (curl / MCP JSON-RPC), not read source, and return: what they tried, verbatim responses that confused them, and ranked issues.
  - 독서가 (books → wants films/series; builds a room of 4 books with reasons, reads lineage and why_echo)
  - 음악 리스너 (albums → anything; checks whether reason bars and quotes make sense; tries weird notes: empty, emoji, 200 chars)
  - 에이전트 개발자 (uses MCP `tools/list`, `get_work_lineage`, `recommend_for_exhibition`, checks the output schema and that versions are consistent across EXPOSED/ADDED)
- [ ] **Step 3: Fix what they found** (tests first for each bug), rerun the suite.
- [ ] **Step 4: Persona round 2** with two fresh personas (a sceptical Letterboxd user, a Korean drama viewer) on the fixed build. Repeat Step 3 if needed.
- [ ] **Step 5: Final checks** `npm run typecheck && npx vitest run && npm run design:check && npm run build`, push, open the PR with the design doc summary, script outputs and persona findings.
