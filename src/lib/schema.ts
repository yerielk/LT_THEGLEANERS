/**
 * Lecta schema (PostgreSQL, Drizzle). Migrations are generated into ./drizzle with `npm run db:generate`.
 *
 * `user`, `session`, `account` and `verification` are the Better Auth tables: the JS property names are the
 * field names Better Auth expects, the SQL column names are snake_case.
 */
import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgEnum, pgTable, primaryKey, real, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { CurationDocument } from "./curation/document";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

// ── auth (Better Auth) ────────────────────────────────────────────────────
export const user = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  isEditorial: boolean("is_editorial").notNull().default(false),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const session = pgTable("sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  expiresAt: ts("expires_at").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [index("sessions_user_idx").on(t.userId)]);

export const account = pgTable("accounts", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: ts("access_token_expires_at"),
  refreshTokenExpiresAt: ts("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [index("accounts_user_idx").on(t.userId)]);

export const verification = pgTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: ts("expires_at").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

/** Personal MCP keys. Only a SHA-256 hash is stored; the key is shown once when it is issued. */
export const apiKeys = pgTable("api_keys", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  prefix: text("prefix").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  createdAt: ts("created_at").notNull().defaultNow(),
  lastUsedAt: ts("last_used_at"),
  revokedAt: ts("revoked_at"),
}, (t) => [index("api_keys_user_idx").on(t.userId)]);

// ── catalog ───────────────────────────────────────────────────────────────
export const mediumEnum = pgEnum("medium", ["FILM", "SERIES", "BOOK", "ALBUM", "TRACK", "PERFORMANCE", "EXHIBITION"]);
export const metadataStatusEnum = pgEnum("metadata_status", ["VERIFIED", "CURATED", "INCOMPLETE"]);
export const tagCategoryEnum = pgEnum("tag_category", ["MOOD", "THEME", "AESTHETIC", "NARRATIVE", "PACE", "SETTING", "FORM"]);
export const tagProvenanceEnum = pgEnum("tag_provenance", ["HUMAN_CURATED", "EXTERNAL", "LLM_SUGGESTED"]);

export const works = pgTable("works", {
  id: text("id").primaryKey(),
  medium: mediumEnum("medium").notNull(),
  title: text("title").notNull(),
  originalTitle: text("original_title"),
  creator: text("creator").notNull(),
  releaseYear: integer("release_year"),
  synopsis: text("synopsis"),
  artworkUrl: text("artwork_url"),
  artworkSource: text("artwork_source"),
  artworkLicenseNote: text("artwork_license_note"),
  externalSource: text("external_source"),
  externalId: text("external_id"),
  sourceUrl: text("source_url"),
  /** TRACK only: the album or single it was released on. */
  album: text("album"),
  // set for works saved from an external catalog (see src/lib/external/types.ts)
  license: text("license"),
  metadataFetchedAt: ts("metadata_fetched_at"),
  /** When the source's terms require the metadata to be refetched. null: we may keep it. */
  metadataExpiresAt: ts("metadata_expires_at"),
  event: jsonb("event").$type<{ venue: string | null; startDate: string | null; endDate: string | null; genre: string | null; workTitle: string | null }>(),
  /** The source's genre labels (see ExternalWork.genres). Evidence for inferred tags, not shown as tags. */
  genres: jsonb("genres").$type<string[]>(),
  metadataStatus: metadataStatusEnum("metadata_status").notNull(),
  coverTone: text("cover_tone"),
  /** Dominant colours of the artwork, most present first. Filled by scripts/extract-palettes.ts or the editor preview. */
  palette: jsonb("palette").$type<{ hex: string; weight: number }[]>(),
  /** When scripts/extract-palettes.ts last failed to read the artwork. It skips the work for a while after. */
  paletteFailedAt: ts("palette_failed_at"),
  /** Wikidata item (Q...) this work was matched to by scripts/link-wikidata.ts, and how: "external_id" | "title_year_creator". */
  wikidataId: text("wikidata_id"),
  wikidataMatchedBy: text("wikidata_matched_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("works_external_uq").on(t.externalSource, t.externalId).where(sql`${t.externalId} IS NOT NULL`),
  index("works_medium_idx").on(t.medium),
  index("works_expires_idx").on(t.metadataExpiresAt),
  index("works_wikidata_idx").on(t.wikidataId),
]);

/**
 * Relations between works from an outside knowledge source (Wikidata, CC0). Stored once, in one direction:
 * BASED_ON (derivative → original), SOUNDTRACK_OF (album → film or series). Lineage reads both directions.
 */
export const workLinks = pgTable("work_links", {
  id: text("id").primaryKey(),
  fromWorkId: text("from_work_id").notNull().references(() => works.id, { onDelete: "cascade" }),
  toWorkId: text("to_work_id").notNull().references(() => works.id, { onDelete: "cascade" }),
  relation: text("relation").notNull(),
  source: text("source").notNull(),
  sourceProperty: text("source_property").notNull(),
  confidence: real("confidence").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("work_links_uq").on(t.fromWorkId, t.toWorkId, t.relation),
  index("work_links_from_idx").on(t.fromWorkId),
  index("work_links_to_idx").on(t.toWorkId),
]);

export const workTags = pgTable("work_tags", {
  id: text("id").primaryKey(),
  workId: text("work_id").notNull().references(() => works.id, { onDelete: "cascade" }),
  tagKey: text("tag_key").notNull(),
  category: tagCategoryEnum("category").notNull(),
  weight: real("weight").notNull(),
  provenance: tagProvenanceEnum("provenance").notNull(),
  evidenceText: text("evidence_text"),
  reviewed: boolean("reviewed").notNull().default(false),
}, (t) => [uniqueIndex("work_tags_uq").on(t.workId, t.tagKey)]);

// ── exhibitions ───────────────────────────────────────────────────────────
export const visibilityEnum = pgEnum("visibility", ["DRAFT", "PRIVATE", "PUBLIC", "UNLISTED"]);

export const exhibitions = pgTable("exhibitions", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull().references(() => user.id),
  slug: text("slug").unique(),
  title: text("title").notNull(),
  description: text("description"),
  visibility: visibilityEnum("visibility").notNull(),
  layoutTemplate: text("layout_template").notNull().default("EDITORIAL_01"),
  curationData: jsonb("curation_data").$type<CurationDocument>(),
  isInProgress: boolean("is_in_progress").notNull().default(false),
  isEditorial: boolean("is_editorial").notNull().default(false),
  number: integer("number").notNull(),
  requestKey: text("request_key"),
  version: integer("version").notNull().default(1),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("exhibitions_request_uq").on(t.ownerId, t.requestKey).where(sql`${t.requestKey} IS NOT NULL`),
  index("exhibitions_owner_idx").on(t.ownerId),
]);

export const exhibitionItems = pgTable("exhibition_items", {
  id: text("id").primaryKey(),
  exhibitionId: text("exhibition_id").notNull().references(() => exhibitions.id, { onDelete: "cascade" }),
  workId: text("work_id").notNull().references(() => works.id),
  position: integer("position").notNull(),
  curatorNote: text("curator_note"),
  visualVariant: text("visual_variant"),
}, (t) => [
  uniqueIndex("exhibition_items_uq").on(t.exhibitionId, t.workId),
  index("exhibition_items_pos_idx").on(t.exhibitionId, t.position),
]);

/** Small, re-encoded editorial images are durable alongside the curation in PostgreSQL. */
export const curationAssets = pgTable("curation_assets", {
  id: text("id").primaryKey(),
  exhibitionId: text("exhibition_id").notNull().references(() => exhibitions.id, { onDelete: "cascade" }),
  data: text("data").notNull(),
  mime: text("mime").notNull(),
  palette: jsonb("palette").$type<{ hex: string; weight: number }[]>().notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("curation_assets_exhibition_idx").on(t.exhibitionId)]);

// ── likes and saved shelves ────────────────────────────────────────────────
export const libraryTargetEnum = pgEnum("library_target", ["WORK", "CURATION"]);

/** One row per person per thing. The target is a work id or an exhibition id, so there is no single foreign key. */
export const likes = pgTable("likes", {
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  targetType: libraryTargetEnum("target_type").notNull(),
  targetId: text("target_id").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.targetType, t.targetId] }), index("likes_target_idx").on(t.targetType, t.targetId)]);

/** A named shelf of saved works and curations. Everyone gets one default shelf on first save. */
export const collections = pgTable("collections", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  isDefault: boolean("is_default").notNull().default(false),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("collections_user_idx").on(t.userId)]);

export const collectionItems = pgTable("collection_items", {
  collectionId: text("collection_id").notNull().references(() => collections.id, { onDelete: "cascade" }),
  targetType: libraryTargetEnum("target_type").notNull(),
  targetId: text("target_id").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.collectionId, t.targetType, t.targetId] })]);

// ── work requests ─────────────────────────────────────────────────────────
export const workRequestStatusEnum = pgEnum("work_request_status", ["PENDING", "ADDED", "DECLINED"]);

/**
 * "찾는 작품이 없어요": a person asks the team to add a work the catalog and the external search could not find.
 * The team adds it (or links one that exists) and the requester is told on their next visit (seenAt).
 */
export const workRequests = pgTable("work_requests", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  medium: mediumEnum("medium").notNull(),
  title: text("title").notNull(),
  creator: text("creator"),
  releaseYear: integer("release_year"),
  /** Anything that helps find it: a link, the album it is on, where it played. */
  note: text("note"),
  status: workRequestStatusEnum("status").notNull().default("PENDING"),
  /** ADDED: the work that answers the request. */
  workId: text("work_id").references(() => works.id, { onDelete: "set null" }),
  /** DECLINED: why, shown to the requester. */
  reply: text("reply"),
  createdAt: ts("created_at").notNull().defaultNow(),
  resolvedAt: ts("resolved_at"),
  /** When the requester saw the answer. null while there is no answer or it is still unread. */
  seenAt: ts("seen_at"),
}, (t) => [index("work_requests_user_idx").on(t.userId), index("work_requests_status_idx").on(t.status)]);

// ── signals and logs ──────────────────────────────────────────────────────
export const signalTypeEnum = pgEnum("signal_type", ["SAVED", "LIKED", "DISLIKED", "CURATED", "RECOMMENDATION_ADDED"]);
export const signalOriginEnum = pgEnum("signal_origin", ["USER_EXPLICIT", "MODEL_SUGGESTED", "CURATORIAL"]);
export const recActionEnum = pgEnum("rec_action", ["EXPOSED", "CLICKED", "ADDED", "DISMISSED"]);

export const tasteSignals = pgTable("taste_signals", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  workId: text("work_id").references(() => works.id),
  exhibitionId: text("exhibition_id").references(() => exhibitions.id, { onDelete: "cascade" }),
  signalType: signalTypeEnum("signal_type").notNull(),
  whyText: text("why_text"),
  structuredTags: jsonb("structured_tags").$type<string[]>(),
  origin: signalOriginEnum("origin").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

/**
 * Embeddings of the reasons people wrote (curator notes of PUBLIC exhibitions, editorial one-line reasons).
 * Filled by scripts/embed-reasons.ts; the request path only reads work_reason_vectors.
 */
export const reasonEmbeddings = pgTable("reason_embeddings", {
  id: text("id").primaryKey(),
  workId: text("work_id").notNull().references(() => works.id, { onDelete: "cascade" }),
  exhibitionId: text("exhibition_id").notNull().references(() => exhibitions.id, { onDelete: "cascade" }),
  /** EXHIBITION_NOTE | EDITORIAL_REASON */
  source: text("source").notNull(),
  /** exhibition_items.id the text came from */
  sourceId: text("source_id").notNull(),
  text: text("text").notNull(),
  textHash: text("text_hash").notNull(),
  model: text("model").notNull(),
  vector: jsonb("vector").$type<number[]>().notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("reason_embeddings_uq").on(t.sourceId, t.model), index("reason_embeddings_work_idx").on(t.workId)]);

/** One unit-length mean reason vector per work and model. */
export const workReasonVectors = pgTable("work_reason_vectors", {
  workId: text("work_id").notNull().references(() => works.id, { onDelete: "cascade" }),
  model: text("model").notNull(),
  vector: jsonb("vector").$type<number[]>().notNull(),
  reasonCount: integer("reason_count").notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.workId, t.model] })]);

/** Score weights per algorithm version. At most one row is active; the engine falls back to the built-in baseline. */
export const recommendationModels = pgTable("recommendation_models", {
  version: text("version").primaryKey(),
  weights: jsonb("weights").$type<Record<string, number>>().notNull(),
  metrics: jsonb("metrics").$type<Record<string, number | null>>().notNull().default({}),
  sampleCount: integer("sample_count").notNull().default(0),
  active: boolean("active").notNull().default(false),
  note: text("note"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("recommendation_models_active_uq").on(t.active).where(sql`${t.active} = true`)]);

export const recommendationEvents = pgTable("recommendation_events", {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  exhibitionId: text("exhibition_id"),
  seedWorkIds: jsonb("seed_work_ids").$type<string[]>().notNull(),
  candidateWorkId: text("candidate_work_id").notNull(),
  score: real("score").notNull(),
  scoreBreakdown: jsonb("score_breakdown").$type<Record<string, number | null>>().notNull(),
  modelVersion: text("model_version").notNull(),
  action: recActionEnum("action").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const userEvents = pgTable("user_events", {
  eventId: uuid("event_id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull(),
  eventType: text("event_type").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  actorKind: text("actor_kind").notNull(),
  props: jsonb("props").$type<Record<string, string>>().notNull().default({}),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [
  index("user_events_user_created_idx").on(t.userId, t.createdAt),
  index("user_events_created_idx").on(t.createdAt),
]);

export const agentActivity = pgTable("agent_activity", {
  id: text("id").primaryKey(),
  actor: text("actor").notNull(),
  toolName: text("tool_name").notNull(),
  requestId: text("request_id"),
  targetType: text("target_type"),
  targetId: text("target_id"),
  status: text("status").notNull(),
  durationMs: integer("duration_ms"),
  safeSummary: jsonb("safe_summary"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("agent_activity_created_idx").on(t.createdAt)]);
