/**
 * Feedback: "개발자에게 피드백". A signed-in person tells the team about the app itself — a bug, an idea, anything —
 * from the same popup as work requests. The team reads it at /admin/feedback.
 */
import { count, desc, eq, gte, and } from "drizzle-orm";
import { z } from "zod";
import { getDb, newId, type Db } from "../db";
import { feedback, user } from "../schema";
import { zodMessage } from "../validators";
import { LectaError } from "./errors";
import type { Actor } from "./actor";
import { canManageRequests } from "./work-requests";

export const FEEDBACK_KINDS = ["BUG", "IDEA", "OTHER"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

/** Notes one person may send in a day. */
export const MAX_FEEDBACK_PER_DAY = 20;

const plain = (max: number) =>
  z.string().max(max).transform((s) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim());

export const createFeedbackSchema = z.object({
  kind: z.enum(FEEDBACK_KINDS).optional().default("OTHER"),
  message: plain(2000).refine((s) => s.length > 0, "내용을 적어 주세요"),
  page: z.string().max(300).optional().nullable().transform((p) => (p && p.startsWith("/") ? p : null)),
});

export interface FeedbackView {
  id: string;
  kind: FeedbackKind;
  message: string;
  page: string | null;
  createdAt: string;
}

export interface AdminFeedbackView extends FeedbackView {
  author: string;
}

const toView = (r: typeof feedback.$inferSelect): FeedbackView => ({
  id: r.id, kind: r.kind, message: r.message, page: r.page, createdAt: r.createdAt.toISOString(),
});

export async function createFeedback(input: unknown, actor: Actor, db: Db = getDb()): Promise<FeedbackView> {
  if (!actor.userId) throw new LectaError("UNAUTHORIZED", "피드백을 보내려면 먼저 로그인해 주세요.");
  const parsed = createFeedbackSchema.safeParse(input);
  if (!parsed.success) throw new LectaError("VALIDATION_ERROR", zodMessage(parsed.error));
  const since = new Date(Date.now() - 24 * 3600_000);
  const [sent] = await db.select({ n: count() }).from(feedback).where(and(eq(feedback.userId, actor.userId), gte(feedback.createdAt, since)));
  if ((sent?.n ?? 0) >= MAX_FEEDBACK_PER_DAY) throw new LectaError("RATE_LIMITED", "오늘은 피드백을 많이 보내 주셨어요. 내일 다시 보내 주세요.");
  const [row] = await db.insert(feedback).values({ id: newId("fb"), userId: actor.userId, ...parsed.data }).returning();
  return toView(row);
}

/** The newest notes first, for the team. */
export async function listFeedbackForTeam(actor: Actor, db: Db = getDb()): Promise<AdminFeedbackView[]> {
  if (!actor.userId) throw new LectaError("UNAUTHORIZED", "Sign in first.");
  if (!canManageRequests(actor)) throw new LectaError("FORBIDDEN", "Only the Lecta team can read feedback.");
  const rows = await db.select({ f: feedback, author: user.name }).from(feedback)
    .innerJoin(user, eq(user.id, feedback.userId))
    .orderBy(desc(feedback.createdAt))
    .limit(200);
  return rows.map((x) => ({ ...toView(x.f), author: x.author }));
}
