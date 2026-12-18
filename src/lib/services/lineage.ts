import { and, eq, inArray, notInArray, or } from "drizzle-orm";
import { getDb, newId, type Db } from "../db";
import { workLinks } from "../schema";
import { MEDIUM_KO, type Medium } from "../media";
import { getWorksByIds, type WorkView } from "./works";

export type LinkRelation = "BASED_ON" | "SOUNDTRACK_OF";

export interface WorkLinkInput {
  fromWorkId: string;
  toWorkId: string;
  relation: LinkRelation;
  sourceProperty: string;
  confidence: number;
}

const WIKIDATA = "WIKIDATA";

/** Makes the WIKIDATA link set equal to `links`: inserts new, updates confidence/property, deletes WIKIDATA rows not listed. Other sources untouched. */
export async function replaceWikidataLinks(links: WorkLinkInput[], db: Db = getDb()): Promise<{ inserted: number; updated: number; removed: number }> {
  const key = (l: { fromWorkId: string; toWorkId: string; relation: string }) => `${l.fromWorkId}|${l.toWorkId}|${l.relation}`;
  const wanted = new Map(links.map((l) => [key(l), l]));
  return db.transaction(async (tx) => {
    const existing = await tx.select().from(workLinks).where(eq(workLinks.source, WIKIDATA));
    const have = new Map(existing.map((r) => [key(r), r]));
    let inserted = 0, updated = 0;
    for (const [k, l] of wanted) {
      const row = have.get(k);
      if (!row) {
        await tx.insert(workLinks).values({ id: newId("wl"), fromWorkId: l.fromWorkId, toWorkId: l.toWorkId, relation: l.relation, source: WIKIDATA, sourceProperty: l.sourceProperty, confidence: l.confidence });
        inserted++;
      } else if (row.confidence !== l.confidence || row.sourceProperty !== l.sourceProperty) {
        await tx.update(workLinks).set({ confidence: l.confidence, sourceProperty: l.sourceProperty }).where(eq(workLinks.id, row.id));
        updated++;
      }
    }
    const stale = existing.filter((r) => !wanted.has(key(r))).map((r) => r.id);
    if (stale.length) await tx.delete(workLinks).where(inArray(workLinks.id, stale));
    return { inserted, updated, removed: stale.length };
  });
}

export type LineageKind = "original" | "adaptation" | "soundtrack" | "scored_work" | "sibling_adaptation";

export interface LineageItem {
  workId: string;
  title: string;
  creator: string;
  medium: Medium;
  releaseYear: number | null;
  coverTone: string | null;
  artwork: WorkView["artwork"];
  kind: LineageKind;
  relationLabel: string;
  viaWorkId: string;
  viaTitle: string;
  viaMedium: Medium;
  confidence: number;
  text: string;
}

const KIND_ORDER: LineageKind[] = ["original", "adaptation", "soundtrack", "scored_work", "sibling_adaptation"];
const LABEL: Record<LineageKind, string> = {
  original: "원작",
  adaptation: "각색",
  soundtrack: "사운드트랙",
  scored_work: "이 음악이 흐르는 작품",
  sibling_adaptation: "같은 원작의 다른 각색",
};

interface Candidate { workId: string; kind: LineageKind; viaWorkId: string; confidence: number; originalId?: string }

/** Direct links of `workIds` in both directions plus sibling adaptations (same BASED_ON target). Excludes `workIds` themselves and `opts.exclude`. Sorted by confidence desc, then kind order (original, adaptation, soundtrack, scored_work, sibling_adaptation), then workId. */
export async function getLineage(workIds: string[], db: Db = getDb(), opts: { exclude?: string[]; limit?: number } = {}): Promise<LineageItem[]> {
  if (!workIds.length) return [];
  const seeds = new Set(workIds);
  const skip = new Set([...workIds, ...(opts.exclude ?? [])]);

  const rows = await db.select().from(workLinks).where(or(inArray(workLinks.fromWorkId, workIds), inArray(workLinks.toWorkId, workIds)));
  const cands: Candidate[] = [];
  const originals: { seedId: string; originalId: string; confidence: number }[] = [];
  for (const r of rows) {
    const basedOn = r.relation === "BASED_ON";
    if (seeds.has(r.fromWorkId)) {
      cands.push({ workId: r.toWorkId, kind: basedOn ? "original" : "scored_work", viaWorkId: r.fromWorkId, confidence: r.confidence });
      if (basedOn) originals.push({ seedId: r.fromWorkId, originalId: r.toWorkId, confidence: r.confidence });
    }
    if (seeds.has(r.toWorkId)) {
      cands.push({ workId: r.fromWorkId, kind: basedOn ? "adaptation" : "soundtrack", viaWorkId: r.toWorkId, confidence: r.confidence });
    }
  }

  if (originals.length) {
    const siblings = await db.select().from(workLinks).where(and(
      eq(workLinks.relation, "BASED_ON"),
      inArray(workLinks.toWorkId, [...new Set(originals.map((o) => o.originalId))]),
      notInArray(workLinks.fromWorkId, workIds),
    ));
    for (const s of siblings) {
      for (const o of originals) {
        if (o.originalId !== s.toWorkId) continue;
        cands.push({ workId: s.fromWorkId, kind: "sibling_adaptation", viaWorkId: o.seedId, confidence: Math.min(o.confidence, s.confidence), originalId: o.originalId });
      }
    }
  }

  const rank = (c: Candidate) => KIND_ORDER.indexOf(c.kind);
  const better = (a: Candidate, b: Candidate) => a.confidence > b.confidence || (a.confidence === b.confidence && rank(a) < rank(b));
  const best = new Map<string, Candidate>();
  for (const c of cands) {
    if (skip.has(c.workId)) continue;
    const cur = best.get(c.workId);
    if (!cur || better(c, cur)) best.set(c.workId, c);
  }
  const picked = [...best.values()]
    .sort((a, b) => b.confidence - a.confidence || rank(a) - rank(b) || a.workId.localeCompare(b.workId))
    .slice(0, opts.limit ?? Infinity);
  if (!picked.length) return [];

  const ids = [...new Set(picked.flatMap((c) => [c.workId, c.viaWorkId, ...(c.originalId ? [c.originalId] : [])]))];
  const byId = new Map((await getWorksByIds(ids, db)).map((w) => [w.id, w]));
  const out: LineageItem[] = [];
  for (const c of picked) {
    const w = byId.get(c.workId), via = byId.get(c.viaWorkId);
    if (!w || !via) continue;
    const label = LABEL[c.kind];
    let text = `「${via.title}」(${MEDIUM_KO[via.medium]})의 ${label}`;
    if (c.kind === "sibling_adaptation") {
      const original = c.originalId ? byId.get(c.originalId) : undefined;
      text = `「${via.title}」와 원작 「${original?.title ?? ""}」을 나눈 ${MEDIUM_KO[w.medium]}`;
    }
    out.push({
      workId: w.id, title: w.title, creator: w.creator, medium: w.medium, releaseYear: w.releaseYear, coverTone: w.coverTone, artwork: w.artwork,
      kind: c.kind, relationLabel: label, viaWorkId: via.id, viaTitle: via.title, viaMedium: via.medium, confidence: c.confidence, text,
    });
  }
  return out;
}
