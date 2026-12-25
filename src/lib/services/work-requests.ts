/**
 * Work requests: "찾는 작품이 없어요".
 *
 * Nobody but the team adds works by hand, so a catalog entry always has one owner and one source. A person who
 * cannot find a work asks for it here; the team links an existing work or enters it, and the requester is told
 * on their next visit. Requests for the same work (same medium and title) are answered together.
 */
import { and, count, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, newId, type Db } from "../db";
import { user, workRequests, works } from "../schema";
import { mediumSchema, zodMessage } from "../validators";
import { normalize } from "../recommendation/tags";
import { adminUserIds, isLocalDeployment } from "../deployment";
import { LectaError } from "./errors";
import type { Actor } from "./actor";
import { invalidateCatalogCache } from "./catalog-cache";
import { getWork, getWorksByIds, type WorkView } from "./works";
import { refreshInferredTags } from "./inferred-tags";

export type WorkRequestStatus = (typeof workRequests.$inferSelect)["status"];

/** Unanswered requests one person may have open at a time. */
export const MAX_PENDING = 20;

const plain = (max: number) =>
  z.string().max(max).transform((s) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim());
const optionalText = (max: number) => plain(max).optional().transform((s) => s || null);
/** The latest release year a request may name. The MCP tool uses the same bounds. */
export const MIN_REQUEST_YEAR = 1000;
export const maxRequestYear = () => new Date().getFullYear() + 5;
const year = z.coerce.number().int().min(MIN_REQUEST_YEAR).refine((y) => y <= maxRequestYear(), { message: "Release year is too far ahead" });
const optionalYear = z.union([year, z.literal("").transform(() => null), z.null()]).optional().transform((y) => y ?? null);
const httpsUrl = z.string().trim().max(500).url().refine((u) => u.startsWith("https://"), "https 주소만 쓸 수 있어요");

export const createRequestSchema = z.object({
  medium: mediumSchema,
  title: plain(120).refine((s) => s.length > 0, "작품 제목을 적어 주세요"),
  creator: optionalText(120),
  releaseYear: optionalYear,
  note: optionalText(500),
});

const manualWorkSchema = z.object({
  medium: mediumSchema,
  title: plain(200).refine((s) => s.length > 0, "title is required"),
  originalTitle: optionalText(200),
  creator: plain(200).refine((s) => s.length > 0, "creator is required"),
  releaseYear: optionalYear,
  synopsis: optionalText(2000),
  artworkUrl: z.union([httpsUrl, z.literal("").transform(() => null), z.null()]).optional().transform((u) => u ?? null),
  sourceUrl: z.union([httpsUrl, z.literal("").transform(() => null), z.null()]).optional().transform((u) => u ?? null),
});

export const resolveRequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("link"), workId: z.string().trim().min(3).max(64).regex(/^[A-Za-z0-9_\-]+$/, "invalid id") }),
  z.object({ action: z.literal("create"), work: manualWorkSchema }),
  z.object({ action: z.literal("decline"), reply: plain(300).refine((s) => s.length > 0, "reply is required") }),
]);

export interface WorkRequestView {
  id: string;
  medium: WorkView["medium"];
  title: string;
  creator: string | null;
  releaseYear: number | null;
  note: string | null;
  status: "PENDING" | "ADDED" | "DECLINED";
  work: WorkView | null;
  reply: string | null;
  createdAt: string;
  resolvedAt: string | null;
  unread: boolean;
}

export interface AdminWorkRequestView extends WorkRequestView {
  requester: string;
  /** Other open requests for the same work: answering this one answers them too. */
  sameCount: number;
}

type Row = typeof workRequests.$inferSelect;

function requireUser(actor: Actor): string {
  if (!actor.userId) throw new LectaError("UNAUTHORIZED", "작품을 신청하려면 먼저 로그인해 주세요.");
  return actor.userId;
}

/** The team: admins on a deployment, anyone signed in locally (like the agent lab). */
export function canManageRequests(actor: Actor): boolean {
  return !!actor.userId && (isLocalDeployment() || adminUserIds().includes(actor.userId));
}

function requireTeam(actor: Actor) {
  if (!actor.userId) throw new LectaError("UNAUTHORIZED", "Sign in first.");
  if (!canManageRequests(actor)) throw new LectaError("FORBIDDEN", "Only the Lecta team can answer work requests.");
}

const sameWorkKey = (medium: string, title: string) => `${medium}:${normalize(title).replace(/\s+/g, "")}`;

async function toViews(rows: Row[], db: Db): Promise<WorkRequestView[]> {
  const found = await getWorksByIds([...new Set(rows.map((r) => r.workId).filter((id): id is string => !!id))], db);
  const byId = new Map(found.map((w) => [w.id, w]));
  return rows.map((r) => ({
    id: r.id,
    medium: r.medium,
    title: r.title,
    creator: r.creator,
    releaseYear: r.releaseYear,
    note: r.note,
    status: r.status,
    work: r.workId ? byId.get(r.workId) ?? null : null,
    reply: r.reply,
    createdAt: r.createdAt.toISOString(),
    resolvedAt: r.resolvedAt?.toISOString() ?? null,
    unread: r.status !== "PENDING" && !r.seenAt,
  }));
}

/** Asking twice for the same work returns the open request instead of adding another. */
export async function createWorkRequest(input: unknown, actor: Actor, db: Db = getDb()): Promise<{ request: WorkRequestView; created: boolean }> {
  const userId = requireUser(actor);
  const parsed = createRequestSchema.safeParse(input);
  if (!parsed.success) throw new LectaError("VALIDATION_ERROR", zodMessage(parsed.error));
  const data = parsed.data;

  const open = await db.select().from(workRequests).where(and(eq(workRequests.userId, userId), eq(workRequests.status, "PENDING")));
  const key = sameWorkKey(data.medium, data.title);
  const same = open.find((r) => sameWorkKey(r.medium, r.title) === key);
  if (same) return { request: (await toViews([same], db))[0], created: false };
  if (open.length >= MAX_PENDING) throw new LectaError("RATE_LIMITED", `아직 답을 기다리는 신청이 ${MAX_PENDING}개예요. 답이 오면 다시 신청해 주세요.`);

  const [row] = await db.insert(workRequests).values({ id: newId("wreq"), userId, ...data }).returning();
  return { request: (await toViews([row], db))[0], created: true };
}

/** The requester's own requests, newest first, with how many answers they have not seen yet. */
export async function listMyWorkRequests(actor: Actor, db: Db = getDb(), opts: { status?: WorkRequestStatus } = {}): Promise<{ requests: WorkRequestView[]; unread: number }> {
  if (!actor.userId) return { requests: [], unread: 0 };
  const mine = eq(workRequests.userId, actor.userId);
  // filtered in the query, so an old answer is still found once a person has more than 50 requests
  const rows = await db.select().from(workRequests).where(opts.status ? and(mine, eq(workRequests.status, opts.status)) : mine)
    .orderBy(desc(workRequests.createdAt)).limit(50);
  const requests = await toViews(rows, db);
  return { requests, unread: requests.filter((r) => r.unread).length };
}

/** Marks every answered request of this person as seen. */
export async function markWorkRequestsSeen(actor: Actor, db: Db = getDb()): Promise<{ seen: number }> {
  const userId = requireUser(actor);
  const rows = await db.update(workRequests).set({ seenAt: new Date() })
    .where(and(eq(workRequests.userId, userId), isNotNull(workRequests.resolvedAt), isNull(workRequests.seenAt)))
    .returning({ id: workRequests.id });
  return { seen: rows.length };
}

export async function listWorkRequestsForTeam(status: "PENDING" | "ADDED" | "DECLINED", actor: Actor, db: Db = getDb()): Promise<AdminWorkRequestView[]> {
  requireTeam(actor);
  const rows = await db.select({ r: workRequests, requester: user.name }).from(workRequests)
    .innerJoin(user, eq(user.id, workRequests.userId))
    .where(eq(workRequests.status, status))
    .orderBy(status === "PENDING" ? workRequests.createdAt : desc(workRequests.resolvedAt))
    .limit(200);
  const views = await toViews(rows.map((x) => x.r), db);
  const keys = rows.map((x) => sameWorkKey(x.r.medium, x.r.title));
  return views.map((v, i) => ({ ...v, requester: rows[i].requester, sameCount: keys.filter((k, j) => j !== i && k === keys[i]).length }));
}

export async function pendingRequestCount(actor: Actor, db: Db = getDb()): Promise<number> {
  if (!canManageRequests(actor)) return 0;
  const [row] = await db.select({ n: count() }).from(workRequests).where(eq(workRequests.status, "PENDING"));
  return row?.n ?? 0;
}

/**
 * Answers a request: link a work already in the catalog, enter a new one by hand, or decline with a reply.
 * Linking or adding also answers the other open requests for the same work.
 */
export async function resolveWorkRequest(id: string, input: unknown, actor: Actor, db: Db = getDb()): Promise<{ resolved: number; work: WorkView | null }> {
  requireTeam(actor);
  const parsed = resolveRequestSchema.safeParse(input);
  if (!parsed.success) throw new LectaError("VALIDATION_ERROR", zodMessage(parsed.error));
  const [request] = await db.select().from(workRequests).where(eq(workRequests.id, id));
  if (!request) throw new LectaError("VALIDATION_ERROR", `No work request "${id}"`);
  if (request.status !== "PENDING") throw new LectaError("CONFLICT", "This request has already been answered.");
  const now = new Date();
  const action = parsed.data;

  if (action.action === "decline") {
    await db.update(workRequests).set({ status: "DECLINED", reply: action.reply, resolvedAt: now }).where(eq(workRequests.id, id));
    return { resolved: 1, work: null };
  }

  let workId: string;
  if (action.action === "link") {
    workId = (await getWork(action.workId, db)).id; // WORK_NOT_FOUND when it is not in the catalog
  } else {
    workId = newId("w");
    await db.insert(works).values({ id: workId, ...action.work, metadataStatus: "CURATED" });
    invalidateCatalogCache();
    await refreshInferredTags([workId], db).catch(() => 0); // a first set of taste tags from the synopsis (never fatal)
  }

  const key = sameWorkKey(request.medium, request.title);
  const open = await db.select({ id: workRequests.id, medium: workRequests.medium, title: workRequests.title }).from(workRequests)
    .where(and(eq(workRequests.status, "PENDING"), eq(workRequests.medium, request.medium)));
  const ids = open.filter((r) => r.id === id || sameWorkKey(r.medium, r.title) === key).map((r) => r.id);
  await db.update(workRequests).set({ status: "ADDED", workId, resolvedAt: now }).where(inArray(workRequests.id, ids));
  return { resolved: ids.length, work: await getWork(workId, db) };
}
