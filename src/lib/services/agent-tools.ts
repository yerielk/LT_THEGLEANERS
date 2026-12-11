import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { getDb, type Db } from "../db";
import { tasteSignals } from "../schema";
import { curationItemSchema, type CurationDocument } from "../curation/document";
import { recommend, type RecommendationResult } from "../recommendation/engine";
import { addItem, getExhibition, listFeatured, updateExhibition, type ExhibitionView } from "./exhibitions";
import { saveCuration } from "./curation-editor";
import { buildProfile, getTaste, type TasteProfile } from "./taste";
import { likedWorkIds } from "./library";
import { tasteMatch, tasteSeeds, tasteVector } from "./home";
import { getWorksByIds, searchWorks, type WorkView } from "./works";
import { createWorkRequest, type WorkRequestView } from "./work-requests";
import { titleKeys } from "./work-twins";
import { LectaError } from "./errors";
import type { Actor } from "./actor";
import type { Medium } from "../data/catalog";

/**
 * What an AI agent may do to a person's curations and with their taste, on top of the web services.
 *
 * A curation made in the web editor keeps its works in its document (curationData.items), and the page is drawn
 * from that document. Editing only the item rows would not show and would be overwritten by the next editor save,
 * so those curations are edited through the document (saveCuration); simple drafts go through addItem/updateExhibition.
 */

async function ownExhibition(id: string, actor: Actor, db: Db): Promise<ExhibitionView> {
  if (!actor.userId) throw new LectaError("UNAUTHORIZED", "Sign in to edit a curation.");
  const ex = await getExhibition(id, actor, db);
  if (!ex.isOwner) throw new LectaError("FORBIDDEN", "Only the owner can edit this curation.");
  return ex;
}

/**
 * saveCuration records every reason in the document as the person's own. Lines an agent wrote, now or in an earlier
 * call, are marked MODEL_SUGGESTED instead, as create_exhibition_draft does, so they do not pass for the person's taste.
 * Saving the curation in the web editor makes them the person's own.
 */
async function saveAsAgent(id: string, document: CurationDocument, version: number, written: string[], actor: Actor, db: Db): Promise<ExhibitionView> {
  const earlier = await db.select({ workId: tasteSignals.workId }).from(tasteSignals)
    .where(and(eq(tasteSignals.exhibitionId, id), eq(tasteSignals.signalType, "CURATED"), eq(tasteSignals.origin, "MODEL_SUGGESTED")));
  const saved = await saveCuration(id, { document, expectedVersion: version }, actor, db);
  const agentLines = [...new Set([...earlier.map((r) => r.workId).filter((w): w is string => !!w), ...written])];
  if (agentLines.length) {
    await db.update(tasteSignals).set({ origin: "MODEL_SUGGESTED" })
      .where(and(eq(tasteSignals.exhibitionId, id), eq(tasteSignals.signalType, "CURATED"), inArray(tasteSignals.workId, agentLines)));
  }
  return saved;
}

export interface AddWorkInput { workId: string; note?: string }

/** Adds one work at the end. Adding a work that is already there changes nothing (alreadyThere), so a retry is safe. */
export async function addWorkToExhibition(id: string, input: AddWorkInput, actor: Actor, db: Db = getDb()): Promise<{ exhibition: ExhibitionView; alreadyThere: boolean }> {
  const ex = await ownExhibition(id, actor, db);
  if (ex.items.some((i) => i.workId === input.workId)) return { exhibition: ex, alreadyThere: true };
  const note = input.note?.trim() || undefined;
  if (ex.curationData) {
    const item = curationItemSchema.parse({ id: input.workId, reason: note ?? "" });
    const document = { ...ex.curationData, items: [...ex.curationData.items, item] };
    return { exhibition: await saveAsAgent(id, document, ex.version, note ? [input.workId] : [], actor, db), alreadyThere: false };
  }
  return { exhibition: await addItem(id, { workId: input.workId, curatorNote: note }, actor, db), alreadyThere: false };
}

export interface EditExhibitionInput {
  expectedVersion: number;
  title?: string;
  description?: string;
  /** Every work already in the curation, in the new order. Cannot add or remove works. */
  order?: string[];
  /** New "why I loved it" lines; an empty note clears it. */
  notes?: { workId: string; note: string }[];
}

/** Edits the title, description, order and notes. Never adds or removes works, and refuses to overwrite a newer version. */
export async function editExhibition(id: string, input: EditExhibitionInput, actor: Actor, db: Db = getDb()): Promise<ExhibitionView> {
  const ex = await ownExhibition(id, actor, db);
  if (input.title === undefined && input.description === undefined && !input.order && !input.notes?.length) {
    throw new LectaError("VALIDATION_ERROR", "Nothing to change: pass title, description, order or notes.");
  }
  if (input.expectedVersion !== ex.version) {
    throw new LectaError("CONFLICT", "This curation changed since you read it. Read it again with get_exhibition and retry.", false, { currentVersion: ex.version });
  }
  const current = ex.items.map((i) => i.workId);
  if (input.order) {
    const same = input.order.length === current.length && new Set(input.order).size === current.length && input.order.every((w) => current.includes(w));
    if (!same) throw new LectaError("VALIDATION_ERROR", "order must list every work already in the curation exactly once. Adding works is add_to_exhibition; removing them is done on the web.");
  }
  const stranger = input.notes?.find((n) => !current.includes(n.workId));
  if (stranger) throw new LectaError("VALIDATION_ERROR", `${stranger.workId} is not in this curation.`);
  const notes = new Map((input.notes ?? []).map((n) => [n.workId, n.note.trim()]));
  const order = input.order ?? current;

  if (ex.curationData) {
    const byId = new Map(ex.curationData.items.map((i) => [i.id, i]));
    const items = order.map((w) => {
      const item = byId.get(w) ?? curationItemSchema.parse({ id: w });
      return notes.has(w) ? { ...item, reason: notes.get(w)! } : item;
    });
    const document = {
      ...ex.curationData,
      title: input.title ?? ex.curationData.title,
      intro: input.description ?? ex.curationData.intro,
      items,
    };
    return saveAsAgent(id, document, ex.version, [...notes].filter(([, note]) => note).map(([w]) => w), actor, db);
  }
  const noteOf = new Map(ex.items.map((i) => [i.workId, i.curatorNote ?? ""]));
  return updateExhibition(id, {
    title: input.title,
    description: input.description,
    items: order.map((w) => ({ workId: w, curatorNote: notes.has(w) ? notes.get(w) : noteOf.get(w) || undefined })),
    expectedVersion: ex.version,
  }, actor, db);
}

export interface MyTaste {
  basedOn: { likedWorks: number; firstRunPicks: number };
  profile: TasteProfile;
  works: WorkView[];
  /** The person's own "why I loved it" lines from their curations, newest first. */
  reasons: { workId: string; title: string; text: string }[];
}

export async function myTaste(actor: Actor, db: Db = getDb()): Promise<MyTaste> {
  if (!actor.userId) throw new LectaError("UNAUTHORIZED", "Sign in to read your taste.");
  const [seeds, liked, picks, rows] = await Promise.all([
    tasteSeeds(actor, db),
    likedWorkIds(actor.userId, db),
    getTaste(actor, db),
    db.select({ workId: tasteSignals.workId, text: tasteSignals.whyText }).from(tasteSignals)
      .where(and(eq(tasteSignals.userId, actor.userId), eq(tasteSignals.signalType, "CURATED"), eq(tasteSignals.origin, "USER_EXPLICIT"), isNotNull(tasteSignals.whyText)))
      .orderBy(desc(tasteSignals.createdAt)).limit(20),
  ]);
  // one line per work, the newest
  const lines: { workId: string; text: string }[] = [];
  for (const r of rows) {
    if (r.workId && r.text?.trim() && !lines.some((l) => l.workId === r.workId)) lines.push({ workId: r.workId, text: r.text });
  }
  lines.splice(10);
  const titles = new Map((await getWorksByIds(lines.map((l) => l.workId), db)).map((w) => [w.id, w.title]));
  return {
    basedOn: { likedWorks: liked.length, firstRunPicks: picks.workIds.length },
    profile: buildProfile(seeds, 8),
    works: seeds,
    reasons: lines.map((l) => ({ workId: l.workId, title: titles.get(l.workId) ?? l.workId, text: l.text.trim() })),
  };
}

export interface ForMe {
  personalised: boolean;
  basedOn: string[];
  works: RecommendationResult["recommendations"];
  curations: { curation: ExhibitionView; match: number }[];
}

/** Works and other people's curations for this person's taste (the same signals as the home page). */
export async function recommendForMe(actor: Actor, opts: { medium?: Medium; limit?: number } = {}, db: Db = getDb()): Promise<ForMe> {
  if (!actor.userId) throw new LectaError("UNAUTHORIZED", "Sign in for recommendations for you.");
  const seeds = await tasteSeeds(actor, db);
  if (!seeds.length) return { personalised: false, basedOn: [], works: [], curations: [] };
  const limit = opts.limit ?? 5;
  const result = await recommend({ seedWorkIds: seeds.map((w) => w.id), targetMedium: opts.medium, limit }, actor, db, { log: false });
  const taste = tasteVector(seeds);
  const curations = (await listFeatured(actor, db))
    .filter((e) => !e.isOwner && e.items.length > 0)
    .map((curation) => ({ curation, match: tasteMatch(curation, taste) }))
    .filter((x) => x.match > 0)
    .sort((a, b) => b.match - a.match)
    .slice(0, Math.min(limit, 5));
  return { personalised: true, basedOn: seeds.map((w) => w.id), works: result.recommendations, curations };
}

export interface MissingWorkInput {
  medium: Medium;
  title: string;
  creator?: string;
  releaseYear?: number;
  note?: string;
  /** The person looked at the catalog works with this title and none is the one they mean. */
  differentWork?: boolean;
}

/**
 * Asks the team to add a work Lecta does not have (the web's "찾는 작품이 없나요?").
 * A work with the same title and medium already in the catalog is shown instead of sending a request, unless the
 * person said it is a different work. Asking again for the same open request returns it (created=false).
 */
export async function requestMissingWork(input: MissingWorkInput, actor: Actor, db: Db = getDb()):
  Promise<{ inCatalog: WorkView[]; request: WorkRequestView | null; created: boolean }> {
  if (!actor.userId) throw new LectaError("UNAUTHORIZED", "Sign in to ask for a work.");
  if (!input.differentWork) {
    const keys = new Set(titleKeys({ title: input.title, originalTitle: null }));
    const { works } = await searchWorks({ q: input.title, medium: input.medium, limit: 20 }, db);
    const inCatalog = works.filter((w) => titleKeys(w).some((k) => keys.has(k)));
    if (inCatalog.length) return { inCatalog, request: null, created: false };
  }
  const { request, created } = await createWorkRequest({
    medium: input.medium, title: input.title, creator: input.creator ?? "", releaseYear: input.releaseYear ?? null, note: input.note ?? "",
  }, actor, db);
  return { inCatalog: [], request, created };
}
