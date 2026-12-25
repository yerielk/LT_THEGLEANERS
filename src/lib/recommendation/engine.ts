import { getDb, newId, type Db } from "../db";
import { recommendationEvents } from "../schema";
import { allWorks, getWorksByIds, type WorkView } from "../services/works";
import { getLineage, type LineageItem } from "../services/lineage";
import { getExhibition } from "../services/exhibitions";
import type { Actor } from "../services/actor";
import { LectaError } from "../services/errors";
import { recommendationRequestSchema, zodMessage, type RecommendationRequest } from "../validators";
import { extractTagsFromText, resolveReasons, normalize, tagLabel, TAG_BY_KEY } from "./tags";
import type { Medium } from "../data/catalog";
import { MEDIUM_KO } from "../media";
import { loadActiveModel } from "./weights";
import { loadReasonVectors, reasonMatch, type ReasonMatch, type ReasonSentence } from "./reason-vectors";
import { josa } from "../korean";
import { GENRE_BY_KEY, genresFor } from "../genres";

/**
 * Collection → Work recommendation that works with zero behavioural data.
 *
 *   score = sum(weight_k * feature_k) over the available features, weights from the active model (see weights.ts),
 *   renormalised over the available features.
 *
 *   S  semantic/context similarity: mean of (a) cosine between candidate tag vector and the seed works'
 *      averaged tag vector and (b) TF-IDF cosine between candidate text and seed + exhibition text.
 *   W  why similarity: weighted overlap between the user's stated reasons (resolved to tag keys) and candidate tags.
 *      Missing when no reasons are given.
 *   C  collection theme fit: overlap between tags found in the exhibition title/description/curator notes and the
 *      candidate's tags. Missing when that text yields no tags.
 *   G  shared genre: IDF-weighted Jaccard between the candidate's genres (genres.ts) and the seeds', IDF taken among
 *      works of the candidate's medium, so "드라마", which most films carry, counts for little and "SF" for more. Only seeds whose genres the
 *      candidate's medium knows are compared (a film's "SF" against a book's "SF"; a film's "드라마" means nothing to a
 *      book). Missing when the candidate has no genre or no such seed exists.
 *   R  reason similarity: centred cosine of the closest pair of stored sentences, one written about a seed and one
 *      about the candidate, rescaled to [0, 1] (0 below the quoting threshold, so a non-zero R always has its quote).
 *      Missing when no seed or the candidate has a stored sentence.
 *   D  diversity: 1 − max tag-cosine to works already picked in this result (greedy MMR); same-creator penalty.
 *   N  novelty: cross-medium bonus (candidate medium not among the seeds) and a penalty for repeating a seed creator.
 *
 *   A candidate that Wikidata links to a seed (its original, adaptation, spin-off, soundtrack or the work it scores)
 *   gets LINEAGE_BONUS × link confidence on top, and the link as its first reason.
 *
 *   Candidates with no relevance signal (S below RELEVANCE_MIN_S, W, C, R all 0 or missing, no link) are left out
 *   whenever any candidate has one, so a result can be shorter than `limit`; when none has, everything competes and
 *   `fallbackUsed` says so.
 *
 * Deterministic: no randomness, ties broken by workId.
 */

export interface Reason {
  type: "shared_theme" | "shared_genre" | "why_match" | "curation_context" | "cross_medium" | "why_echo" | "lineage";
  tag?: string;
  tagLabel?: string;
  evidenceWorkId?: string;
  evidenceWorkTitle?: string;
  evidenceText?: string;
  text: string;
}

export interface Recommendation {
  workId: string;
  title: string;
  creator: string;
  medium: Medium;
  releaseYear: number | null;
  coverTone: string | null;
  artwork: WorkView["artwork"];
  score: number;
  scoreBreakdown: { semantic: number; why: number | null; theme: number | null; reason: number | null; genre: number | null; diversity: number; discovery: number; lineage: number | null };
  matchedTags: string[];
  reasons: Reason[];
  provenance: "curated_metadata";
  source: string;
  confidenceLabel: "editorially_matched" | "exploratory";
}

export interface RecommendationResult {
  recommendations: Recommendation[];
  /** Version of the active weight model; pass it back as `modelVersion` when adding a recommended work. */
  modelVersion: string;
  /** Same as modelVersion, kept for older clients. */
  algorithmVersion: string;
  fallbackUsed: boolean;
  excludedSeedIds: string[];
  seeds: { workId: string; title: string; medium: Medium }[];
  appliedReasons: { key: string; label: string; from: string }[];
  collectionTags: { key: string; label: string; from: string }[];
  lineage: LineageItem[];
}

type Vec = Map<string, number>;

const round = (x: number) => Math.round(x * 1000) / 1000;
/** Added to the score of a candidate Wikidata links to a seed, times the link's confidence. */
const LINEAGE_BONUS = 0.3;
/** Below this S (tag cosine and TF-IDF cosine averaged) a candidate shares nothing worth naming with the seeds. */
const RELEVANCE_MIN_S = 0.05;
/** G at or above this, on a genre at least this distinctive, counts as relevance and is said in a reason. */
const GENRE_RELEVANT = 0.3;
/** IDF 1.5 is a genre on at most about 60% of the medium's works: "드라마" on films is below it, "SF" well above. */
const GENRE_MIN_IDF = 1.5;
const WHO: Record<ReasonSentence["source"], string> = { EDITORIAL_REASON: "편집팀이", EXHIBITION_NOTE: "다른 큐레이터가" };
/** Cuts at the last space before `n` so no word is split; the ellipsis says it goes on. */
const clipText = (t: string, n: number) => {
  if (t.length <= n) return t;
  const cut = t.slice(0, n - 1);
  const space = cut.lastIndexOf(" ");
  return `${space > n / 2 ? cut.slice(0, space) : cut}…`;
};
/** Tag labels that are modifiers (아련한, 색감이 좋은) rather than nouns (가족, 오래 남는 여운) need a noun after them. */
const isModifier = (label: string) => /(한|운|인|은|는)$/.test(label) && !/여운$/.test(label);
const asNoun = (label: string) => (isModifier(label) ? `${label} 작품` : label);
/** The user's phrase already is the label (여운 / 오래 남는 여운): repeating it would say nothing. */
const sameWords = (phrase: string, label: string) => {
  const a = normalize(phrase), b = normalize(label);
  return a === b || a.includes(b) || b.includes(a);
};

function tagVec(w: WorkView): Vec {
  return new Map(w.tags.map((t) => [t.key, t.weight]));
}

function cosine(a: Vec, b: Vec): number {
  let dot = 0, na = 0, nb = 0;
  for (const [k, v] of a) {
    na += v * v;
    const bv = b.get(k);
    if (bv) dot += v * bv;
  }
  for (const v of b.values()) nb += v * v;
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

const STOP = new Set("a an the of and or to in on for with by from at is are was were be it its this that as about after into their they we our your you his her he she them who what".split(" "));

function tokens(text: string): string[] {
  return normalize(text).split(" ").filter((t) => t.length > 1 && !STOP.has(t));
}

function workText(w: WorkView): string {
  const tagWords = w.tags.map((t) => `${t.key.replace(/_/g, " ")} ${TAG_BY_KEY[t.key]?.en ?? ""}`).join(" ");
  return `${w.title} ${w.creator} ${w.synopsis ?? ""} ${tagWords}`;
}

function tfidf(docTokens: string[], idf: Map<string, number>): Vec {
  const tf = new Map<string, number>();
  for (const t of docTokens) tf.set(t, (tf.get(t) ?? 0) + 1);
  const v: Vec = new Map();
  for (const [t, c] of tf) v.set(t, c * (idf.get(t) ?? 0));
  return v;
}

export interface TextIndex { docs: Map<string, string[]>; idf: Map<string, number> }

// Keyed by the array allWorks() caches, so an index lives exactly as long as the catalog it was computed from.
const textIndexes = new WeakMap<WorkView[], TextIndex>();

/** Tokens per work and inverse document frequencies over the whole catalog, computed once per loaded catalog. */
export function catalogTextIndex(catalog: WorkView[]): TextIndex {
  const known = textIndexes.get(catalog);
  if (known) return known;
  const docs = new Map(catalog.map((w) => [w.id, tokens(workText(w))]));
  const df = new Map<string, number>();
  for (const toks of docs.values()) for (const t of new Set(toks)) df.set(t, (df.get(t) ?? 0) + 1);
  const idf = new Map([...df].map(([t, n]) => [t, Math.log((1 + catalog.length) / (1 + n)) + 1]));
  const index = { docs, idf };
  textIndexes.set(catalog, index);
  return index;
}

export async function recommend(input: RecommendationRequest, actor: Actor, db: Db = getDb(), opts: { log?: boolean } = {}): Promise<RecommendationResult> {
  const parsed = recommendationRequestSchema.safeParse(input);
  if (!parsed.success) throw new LectaError("VALIDATION_ERROR", zodMessage(parsed.error));
  const req = parsed.data;
  const model = await loadActiveModel(db);
  const WEIGHTS = model.weights;

  const catalog = await allWorks(db);
  const byId = new Map(catalog.map((w) => [w.id, w]));

  // ── 1. seeds and collection context ──────────────────────────────────────
  let seedIds = req.seedWorkIds ?? [];
  let title = req.collectionTitle ?? "";
  let description = req.description ?? "";
  const notes: { workId: string; note: string }[] = [];
  if (req.exhibitionId) {
    const ex = await getExhibition(req.exhibitionId, actor, db); // enforces read permission
    seedIds = [...new Set([...ex.items.map((i) => i.workId), ...seedIds])];
    title = title || ex.title;
    description = description || ex.description || "";
    for (const i of ex.items) if (i.curatorNote) notes.push({ workId: i.workId, note: i.curatorNote });
  }
  if (!seedIds.length) throw new LectaError("VALIDATION_ERROR", "Provide an exhibitionId or at least one seedWorkId.");
  // the web and MCP servers cache separately: a seed the other one just saved may not be in this cached catalog yet
  for (const w of await getWorksByIds(seedIds.filter((id) => !byId.has(id)), db)) byId.set(w.id, w);
  const missing = seedIds.filter((id) => !byId.has(id));
  if (missing.length) throw new LectaError("WORK_NOT_FOUND", `Unknown seed work id(s): ${missing.join(", ")}`, false, { missing });
  const seeds = seedIds.map((id) => byId.get(id)!);

  // what people wrote about the seeds and the candidates; null when nothing is embedded yet
  const reasonVectors = await loadReasonVectors(db);
  // works Wikidata links to a seed (never the seeds themselves), best link per work
  const lineage = await getLineage(seedIds, db, { exclude: req.excludedWorkIds ?? [] });
  const linkOf = new Map(lineage.map((l) => [l.workId, l]));

  // seed profile: average tag vector, and which seed carries each tag most strongly (for evidence)
  const seedVec: Vec = new Map();
  const tagEvidence = new Map<string, { work: WorkView; weight: number }>();
  for (const s of seeds) {
    for (const t of s.tags) {
      seedVec.set(t.key, (seedVec.get(t.key) ?? 0) + t.weight / seeds.length);
      const cur = tagEvidence.get(t.key);
      if (!cur || t.weight > cur.weight || (t.weight === cur.weight && s.id < cur.work.id)) tagEvidence.set(t.key, { work: s, weight: t.weight });
    }
  }

  const whyTags = resolveReasons(req.likedReasons);
  const collectionText = [title, description, ...notes.map((n) => n.note)].join(". ");
  const collectionTags = extractTagsFromText(collectionText);

  // ── 2. candidate pool ────────────────────────────────────────────────────
  const excluded = new Set([...seedIds, ...(req.excludedWorkIds ?? [])]);
  const seedMedia = new Set(seeds.map((s) => s.medium));
  const seedCreators = new Set(seeds.map((s) => normalize(s.creator)));
  const seedTitles = new Set(seeds.map((s) => normalize(s.title)));
  // exclude seeds, explicit exclusions, incomplete metadata and same-title works in another medium unless Wikidata
  // links them to a seed (then they are the adaptation or original the reader is after)
  let pool = catalog.filter((w) => !excluded.has(w.id) && w.metadataStatus !== "INCOMPLETE" && (!seedTitles.has(normalize(w.title)) || linkOf.has(w.id)));
  if (req.targetMedium) pool = pool.filter((w) => w.medium === req.targetMedium);
  if (!pool.length) throw new LectaError("RECOMMENDATION_EMPTY", "No catalog works left to recommend for these filters.");

  // TF-IDF over the whole catalog
  const { docs, idf } = catalogTextIndex(catalog);
  const queryVec = tfidf([...seeds.flatMap((s) => docs.get(s.id) ?? tokens(workText(s))), ...tokens(collectionText)], idf);

  // genre IDF within each medium, for G: "소설" is on nearly every book, however rare it is in the whole catalog
  const genreDf = new Map<string, number>(), mediumSize = new Map<Medium, number>();
  for (const w of catalog) {
    mediumSize.set(w.medium, (mediumSize.get(w.medium) ?? 0) + 1);
    for (const k of w.genreKeys) genreDf.set(`${w.medium}|${k}`, (genreDf.get(`${w.medium}|${k}`) ?? 0) + 1);
  }
  const genreIdf = (m: Medium, k: string) => Math.log((1 + (mediumSize.get(m) ?? 0)) / (1 + (genreDf.get(`${m}|${k}`) ?? 0))) + 1;
  const vocab = new Map<Medium, Set<string>>();
  const vocabOf = (m: Medium) => vocab.get(m) ?? vocab.set(m, new Set(genresFor(m).map((g) => g.key))).get(m)!;
  /**
   * G for a candidate: IDF-weighted Jaccard between its genres and the seeds' genre profile (the share of comparable
   * seeds carrying each genre), over the genres the candidate's medium has. Also the shared genre that weighs most and
   * a seed carrying it, for the reason line.
   */
  function genreFit(w: WorkView): { score: number; key: string; idf: number; seed: WorkView } | null {
    if (!w.genreKeys.length) return null;
    const known = vocabOf(w.medium);
    const comparable = seeds.filter((s) => s.genreKeys.some((k) => known.has(k)));
    if (!comparable.length) return null;
    const mine = new Set(w.genreKeys);
    const keys = new Set([...mine, ...comparable.flatMap((s) => s.genreKeys.filter((k) => known.has(k)))]);
    let num = 0, den = 0, best: { weight: number; key: string; idf: number; seed: WorkView } | null = null;
    for (const k of keys) {
      const idfK = genreIdf(w.medium, k);
      const holders = comparable.filter((s) => s.genreKeys.includes(k));
      const p = holders.length / comparable.length, c = mine.has(k) ? 1 : 0;
      num += idfK * Math.min(c, p);
      den += idfK * Math.max(c, p);
      if (c && holders.length && (!best || idfK * p > best.weight + 1e-12)) best = { weight: idfK * p, key: k, idf: idfK, seed: holders[0] };
    }
    return { score: den ? num / den : 0, key: best?.key ?? "", idf: best?.idf ?? 0, seed: best?.seed ?? comparable[0] };
  }
  /** A shared genre worth acting on: the genres mostly agree and the shared one is not on most works of the medium. */
  const genreSpeaks = (g: ReturnType<typeof genreFit>) => !!g && !!g.key && g.score >= GENRE_RELEVANT && g.idf >= GENRE_MIN_IDF;

  // ── 3. base features ─────────────────────────────────────────────────────
  interface Cand { w: WorkView; vec: Vec; S: number; W: number | null; C: number | null; R: ReasonMatch | null; G: ReturnType<typeof genreFit>; N: number; L: LineageItem | null }
  const cands: Cand[] = pool.map((w) => {
    const vec = tagVec(w);
    const S = 0.5 * cosine(vec, seedVec) + 0.5 * cosine(tfidf(docs.get(w.id)!, idf), queryVec);
    const W = whyTags.length ? whyTags.reduce((acc, t) => acc + (vec.get(t.key) ?? 0), 0) / whyTags.length : null;
    const C = collectionTags.length ? collectionTags.reduce((acc, t) => acc + (vec.get(t.key) ?? 0), 0) / collectionTags.length : null;
    const R = reasonVectors ? reasonMatch(reasonVectors, seedIds, w.id) : null;
    let N = seedMedia.has(w.medium) ? 0.4 : 1;
    if (seedCreators.has(normalize(w.creator))) N -= 0.3;
    return { w, vec, S, W, C, R, G: genreFit(w), N: Math.max(0, N), L: linkOf.get(w.id) ?? null };
  });

  // ── 4. greedy MMR selection with renormalised weights ────────────────────
  // a genre counts as relevance only when it says something: sharing "드라마" alone would make nearly every film related
  const related = cands.filter((c) => c.S >= RELEVANCE_MIN_S || (c.W ?? 0) > 0 || (c.C ?? 0) > 0 || (c.R?.score ?? 0) > 0 || genreSpeaks(c.G) || c.L);
  const remaining = related.length ? related : [...cands];
  const limit = Math.min(req.limit ?? 3, remaining.length);
  const picked: { c: Cand; D: number; score: number }[] = [];
  while (picked.length < limit) {
    let best: { c: Cand; D: number; score: number } | null = null;
    for (const c of remaining) {
      const maxSim = picked.length ? Math.max(...picked.map((p) => cosine(c.vec, p.c.vec))) : 0;
      let D = 1 - maxSim;
      if (picked.some((p) => normalize(p.c.w.creator) === normalize(c.w.creator))) D *= 0.5;
      const parts: [number, number][] = [[WEIGHTS.S, c.S], [WEIGHTS.D, D], [WEIGHTS.N, c.N]];
      if (c.W !== null) parts.push([WEIGHTS.W, c.W]);
      if (c.C !== null) parts.push([WEIGHTS.C, c.C]);
      if (c.R !== null) parts.push([WEIGHTS.R, c.R.score]);
      if (c.G !== null) parts.push([WEIGHTS.G, c.G.score]);
      const wsum = parts.reduce((a, [w]) => a + w, 0);
      let score = parts.reduce((a, [w, v]) => a + w * v, 0) / wsum;
      if (c.L) score = Math.min(1, score + LINEAGE_BONUS * c.L.confidence);
      if (!best || score > best.score + 1e-12 || (Math.abs(score - best.score) <= 1e-12 && c.w.id < best.c.w.id)) best = { c, D, score };
    }
    picked.push(best!);
    remaining.splice(remaining.indexOf(best!.c), 1);
  }

  // ── 5. explanations grounded in WorkTag rows and user input ──────────────
  const recs: Recommendation[] = [];
  for (const { c, D, score } of picked) {
    const reasons: Reason[] = [];
    // the Wikidata link to a seed: the adaptation, original, spin-off or soundtrack the reader may be after
    if (c.L) {
      reasons.push({ type: "lineage", evidenceWorkId: c.L.viaWorkId, evidenceWorkTitle: c.L.viaTitle, text: c.L.text });
    }
    // the sentence someone wrote about this work that most resembles a sentence written about a seed, with who wrote them
    const pair = c.R?.pair;
    if (pair) {
      const seedTitle = byId.get(pair.seed.workId)?.title ?? "";
      const mine = `"${clipText(pair.candidate.text, 60)}"`, theirs = `"${clipText(pair.seed.text, 60)}"`;
      const seedSide = WHO[pair.seed.source] === WHO[pair.candidate.source] ? "" : `${WHO[pair.seed.source]} `;
      reasons.push({
        type: "why_echo", evidenceWorkId: pair.seed.workId, evidenceWorkTitle: seedTitle, evidenceText: pair.candidate.text,
        text: `${WHO[pair.candidate.source]} 「${c.w.title}」에 남긴 ${mine}${josa(mine, "은/는")} ${seedSide}「${seedTitle}」에 남긴 ${theirs}${josa(theirs, "와/과")} 닮았다`,
      });
    }
    const shared = c.w.tags
      .filter((t) => seedVec.has(t.key))
      .map((t) => ({ key: t.key, contrib: t.weight * (seedVec.get(t.key) ?? 0) }))
      .sort((a, b) => b.contrib - a.contrib || a.key.localeCompare(b.key));
    for (const s of shared.slice(0, 2)) {
      const ev = tagEvidence.get(s.key)!;
      reasons.push({
        type: "shared_theme", tag: s.key, tagLabel: tagLabel(s.key), evidenceWorkId: ev.work.id, evidenceWorkTitle: ev.work.title,
        text: isModifier(tagLabel(s.key)) ? `「${ev.work.title}」처럼 ${tagLabel(s.key)} 작품` : `「${ev.work.title}」에서 이어지는 ${tagLabel(s.key)}`,
      });
    }
    // the genre it shares with a seed, when that says something (a lone shared "드라마" is not worth saying)
    if (c.G && genreSpeaks(c.G) && reasons.length < 3) {
      const ko = GENRE_BY_KEY[c.G.key].ko;
      reasons.push({ type: "shared_genre", evidenceWorkId: c.G.seed.id, evidenceWorkTitle: c.G.seed.title, text: `「${c.G.seed.title}」${josa(c.G.seed.title, "와/과")} 같은 ${ko} 장르` });
    }
    for (const t of whyTags) {
      if (c.vec.has(t.key) && reasons.filter((r) => r.type === "why_match").length < 1) {
        const label = tagLabel(t.key);
        const text = sameWords(t.phrase, label) ? `좋아한 이유 "${t.phrase}" 그대로` : `좋아한 이유 "${t.phrase}"${josa(t.phrase, "와/과")} 닮은 ${asNoun(label)}`;
        reasons.push({ type: "why_match", tag: t.key, tagLabel: label, evidenceText: t.phrase, text });
      }
    }
    for (const t of collectionTags) {
      if (c.vec.has(t.key) && !reasons.some((r) => r.tag === t.key)) {
        const label = tagLabel(t.key);
        const text = sameWords(t.phrase, label) ? `큐레이션 문구 "${t.phrase}"에 닿는 작품` : `큐레이션 문구 "${t.phrase}"${josa(t.phrase, "와/과")} 닿는 ${asNoun(label)}`;
        reasons.push({ type: "curation_context", tag: t.key, tagLabel: label, evidenceText: t.phrase, text });
        break;
      }
    }
    if (!seedMedia.has(c.w.medium)) {
      reasons.push({ type: "cross_medium", text: req.exhibitionId ? `이 큐레이션에 아직 없는 ${MEDIUM_KO[c.w.medium]}` : `고른 작품들에 없던 ${MEDIUM_KO[c.w.medium]}` });
    }
    const groundedReasons = reasons.filter((r) => r.type !== "cross_medium").length;
    recs.push({
      workId: c.w.id,
      title: c.w.title,
      creator: c.w.creator,
      medium: c.w.medium,
      releaseYear: c.w.releaseYear,
      coverTone: c.w.coverTone,
      artwork: c.w.artwork,
      score: round(score),
      scoreBreakdown: {
        semantic: round(c.S), why: c.W === null ? null : round(c.W), theme: c.C === null ? null : round(c.C), reason: c.R === null ? null : round(c.R.score),
        genre: c.G === null ? null : round(c.G.score),
        diversity: round(D), discovery: round(c.N), lineage: c.L ? round(c.L.confidence) : null,
      },
      matchedTags: shared.map((s) => s.key),
      reasons,
      provenance: "curated_metadata",
      source: c.w.source.name,
      confidenceLabel: groundedReasons >= 2 && score >= 0.4 ? "editorially_matched" : "exploratory",
    });
  }

  const fallbackUsed = recs.length > 0 && recs.every((r) => r.matchedTags.length === 0);

  if (opts.log !== false && recs.length) {
    await db.insert(recommendationEvents).values(recs.map((r) => ({
      id: newId("rev"), userId: actor.userId, exhibitionId: req.exhibitionId ?? null, seedWorkIds: seedIds, candidateWorkId: r.workId,
      score: r.score, scoreBreakdown: r.scoreBreakdown, modelVersion: model.version, action: "EXPOSED" as const,
    })));
  }

  return {
    recommendations: recs,
    modelVersion: model.version,
    algorithmVersion: model.version,
    fallbackUsed,
    excludedSeedIds: [...excluded],
    seeds: seeds.map((s) => ({ workId: s.id, title: s.title, medium: s.medium })),
    appliedReasons: whyTags.map((t) => ({ key: t.key, label: tagLabel(t.key), from: t.phrase })),
    collectionTags: collectionTags.map((t) => ({ key: t.key, label: tagLabel(t.key), from: t.phrase })),
    lineage: lineage.slice(0, 6),
  };
}
