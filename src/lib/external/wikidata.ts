/**
 * Wikidata (CC0): finds the entity of a work and the relations between entities (based on, derivative work,
 * soundtrack). Only titles, years, creators and external ids are ever sent; no synopsis text.
 *
 * Wikidata asks bots for a descriptive User-Agent and a modest request rate. All three request kinds
 * (SPARQL, search, entity lookup) share one queue, one request per `minIntervalMs`.
 */
import { LectaError } from "../services/errors";
import type { Medium } from "../media";
import { normalize } from "../recommendation/tags";
import { titleKeys } from "../services/work-twins";
import type { WorkLinkInput } from "../services/lineage";

const API = "https://www.wikidata.org/w/api.php";
const SPARQL = "https://query.wikidata.org/sparql";
const DEFAULT_UA = "Lecta/0.1 (+https://github.com/yerielk/LT_THEGLEANERS)";
const BATCH = 50;
const RETRY_AFTER_MS = 3000;

export type ExternalIdProperty = "P4947" | "P4983" | "P212" | "P436" | "P4404";

/**
 * TMDB movie:<id> → P4947, tv:<id> → P4983, KAKAO_BOOK ISBN → P212, MUSICBRAINZ ALBUM → P436, TRACK → P4404. null for other sources.
 * ISBNs stay bare digits: Wikidata mostly stores them hyphenated, but where the hyphens go needs the ISBN range table,
 * so the SPARQL query compares with the hyphens stripped.
 */
export function externalIdProperty(w: { externalSource: string | null; externalId: string | null; medium: string }): { property: ExternalIdProperty; values: string[] } | null {
  const id = w.externalId?.trim();
  if (!w.externalSource || !id) return null;
  if (w.externalSource === "TMDB") {
    const m = /^(movie|tv):(\d+)$/.exec(id);
    return m ? { property: m[1] === "movie" ? "P4947" : "P4983", values: [m[2]] } : null;
  }
  if (w.externalSource === "KAKAO_BOOK") {
    const isbns = id.split(/\s+/).map((s) => s.replace(/[^0-9Xx]/g, "").toUpperCase()).filter((s) => s.length === 13 || s.length === 10);
    return isbns.length ? { property: "P212", values: [...new Set(isbns.sort((a, b) => b.length - a.length))].slice(0, 1) } : null;
  }
  if (w.externalSource === "MUSICBRAINZ") {
    if (w.medium === "ALBUM") return { property: "P436", values: [id] };
    if (w.medium === "TRACK") return { property: "P4404", values: [id] };
  }
  return null;
}

export interface WikidataEntity {
  id: string;
  labels: Record<string, string>;
  instanceOf: string[];
  year: number | null;
  /** Labels (en and ko) of P57 director, P50 author, P175 performer, P86 composer, P170 creator. */
  creators: string[];
  basedOn: string[];
  derivativeWorks: string[];
  soundtracks: string[];
}

export interface WikidataClient {
  /** key → QID, SPARQL VALUES in batches of 50. */
  resolveByExternalIds(items: { key: string; property: ExternalIdProperty; values: string[] }[]): Promise<Map<string, string>>;
  /** wbsearchentities, limit 5. */
  searchCandidates(label: string, language: "en" | "ko"): Promise<string[]>;
  /** wbgetentities in batches of 50; creator labels are resolved with one more wbgetentities per batch. */
  getEntities(qids: string[]): Promise<Map<string, WikidataEntity>>;
}

export const MEDIUM_CLASSES: Record<Medium, string[]> = {
  FILM: ["Q11424", "Q24862", "Q202866"],
  SERIES: ["Q5398426", "Q1259759", "Q63952888", "Q526877", "Q15416", "Q581714"],
  BOOK: ["Q7725634", "Q8261", "Q47461344", "Q571", "Q49084", "Q1279564"],
  ALBUM: ["Q482994", "Q208569"],
  TRACK: ["Q134556", "Q7366", "Q2188189"],
  PERFORMANCE: ["Q2743", "Q1344", "Q7777570", "Q25379"],
  EXHIBITION: ["Q464980"],
};

const CREATOR_PROPERTIES = ["P57", "P50", "P175", "P86", "P170"];
const YEAR_PROPERTIES = ["P577", "P580", "P571"];

interface Snak { snaktype?: string; datavalue?: { value?: unknown } }
interface Claim { mainsnak?: Snak }
interface RawEntity { id: string; labels?: Record<string, { value: string }>; claims?: Record<string, Claim[]> }

const values = (e: RawEntity, p: string): unknown[] =>
  (e.claims?.[p] ?? []).filter((c) => c.mainsnak?.snaktype === "value").map((c) => c.mainsnak?.datavalue?.value);
const itemIds = (e: RawEntity, p: string): string[] =>
  values(e, p).map((v) => (v as { id?: string })?.id).filter((x): x is string => typeof x === "string");
const yearOf = (v: unknown): number | null => {
  const m = /^\+?(\d{4})-/.exec((v as { time?: string })?.time ?? "");
  return m ? Number(m[1]) : null;
};
const labelsOf = (e: RawEntity) => Object.fromEntries(Object.entries(e.labels ?? {}).map(([k, v]) => [k, v.value]));

/** Earliest year of the first of P577 (publication), P580 (start), P571 (inception) that has one: series items often lack P577. */
function earliestYear(e: RawEntity): number | null {
  for (const p of YEAR_PROPERTIES) {
    const years = values(e, p).map(yearOf).filter((y): y is number => y !== null);
    if (years.length) return Math.min(...years);
  }
  return null;
}

export function createWikidataClient(opts: { fetch?: typeof fetch; minIntervalMs?: number; userAgent?: string } = {}): WikidataClient {
  const interval = opts.minIntervalMs ?? 1000;
  const f = opts.fetch ?? fetch;
  const ua = opts.userAgent ?? DEFAULT_UA;
  let queue: Promise<unknown> = Promise.resolve();
  let last = -Infinity;
  const labelCache = new Map<string, string[]>();

  /** Every request, of any kind, goes through here: one at a time, `interval` apart. */
  function send(url: string, init: RequestInit = {}, accept = "application/json"): Promise<unknown> {
    const run = async () => {
      const once = async () => {
        const wait = last + interval - Date.now();
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        last = Date.now();
        return f(url, { ...init, headers: { "User-Agent": ua, Accept: accept, ...init.headers }, signal: AbortSignal.timeout(60_000) });
      };
      const pause = () => new Promise((r) => setTimeout(r, Math.min(RETRY_AFTER_MS, Math.max(interval, 1) * 3)));
      let res: Response;
      try {
        try {
          res = await once();
        } catch {
          await pause(); // a timeout or a dropped connection: one more try
          res = await once();
        }
        if (res.status === 429 || res.status >= 500) {
          await pause();
          res = await once();
        }
      } catch (e) {
        throw new LectaError("SERVICE_UNAVAILABLE", `Wikidata did not answer (${e instanceof Error ? e.name : "error"})`);
      }
      if (res.status === 429) throw new LectaError("RATE_LIMITED", "Wikidata is rate limiting us");
      if (!res.ok) throw new LectaError("SERVICE_UNAVAILABLE", `Wikidata answered ${res.status}`);
      return res.json();
    };
    const result = queue.then(run, run);
    queue = result.catch(() => undefined);
    return result;
  }

  const api = (params: Record<string, string>) => send(`${API}?${new URLSearchParams({ ...params, format: "json" })}`);
  const chunks = <T,>(xs: T[]) => Array.from({ length: Math.ceil(xs.length / BATCH) }, (_, i) => xs.slice(i * BATCH, (i + 1) * BATCH));
  const lit = (s: string) => `"${s.replace(/[\\"]/g, "\\$&")}"`;

  async function resolveByExternalIds(items: { key: string; property: ExternalIdProperty; values: string[] }[]) {
    const out = new Map<string, string>();
    const byProperty = new Map<ExternalIdProperty, { key: string; value: string }[]>();
    for (const it of items) for (const v of it.values) byProperty.set(it.property, [...(byProperty.get(it.property) ?? []), { key: it.key, value: v }]);
    for (const [property, pairs] of byProperty) {
      for (const batch of chunks(pairs)) {
        const rows = batch.map((p) => `(${lit(p.key)} ${lit(p.value)})`).join(" ");
        const match = property === "P212"
          ? `{ ?item wdt:P212 ?v } UNION { ?item wdt:P212 ?isbn . FILTER(REPLACE(STR(?isbn), "-", "") = ?v) }`
          : `?item wdt:${property} ?v .`;
        const query = `SELECT ?key ?item WHERE { VALUES (?key ?v) { ${rows} } ${match} }`;
        const data = (await send(SPARQL, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ query }).toString(),
        }, "application/sparql-results+json")) as { results?: { bindings?: { key: { value: string }; item: { value: string } }[] } };
        for (const b of data.results?.bindings ?? []) {
          const qid = /Q\d+$/.exec(b.item.value)?.[0];
          if (qid && !out.has(b.key.value)) out.set(b.key.value, qid);
        }
      }
    }
    return out;
  }

  async function searchCandidates(label: string, language: "en" | "ko") {
    const data = (await api({ action: "wbsearchentities", search: label, language, uselang: language, type: "item", limit: "5" })) as { search?: { id: string }[] };
    return (data.search ?? []).map((s) => s.id);
  }

  async function creatorLabels(qids: string[]) {
    const need = [...new Set(qids)].filter((q) => !labelCache.has(q));
    for (const batch of chunks(need)) {
      const data = (await api({ action: "wbgetentities", ids: batch.join("|"), props: "labels", languages: "en|ko" })) as { entities?: Record<string, RawEntity> };
      for (const q of batch) {
        const l = data.entities?.[q]?.labels;
        labelCache.set(q, [l?.en?.value, l?.ko?.value].filter((x): x is string => !!x));
      }
    }
  }

  async function getEntities(qids: string[]) {
    const out = new Map<string, WikidataEntity>();
    for (const batch of chunks([...new Set(qids)])) {
      const data = (await api({ action: "wbgetentities", ids: batch.join("|"), props: "labels|claims", languages: "en|ko" })) as { entities?: Record<string, RawEntity> };
      const raw = batch.map((q) => data.entities?.[q]).filter((e): e is RawEntity => !!e?.id && !!e.claims);
      await creatorLabels(raw.flatMap((e) => CREATOR_PROPERTIES.flatMap((p) => itemIds(e, p))));
      for (const e of raw) {
        out.set(e.id, {
          id: e.id,
          labels: labelsOf(e),
          instanceOf: itemIds(e, "P31"),
          year: earliestYear(e),
          creators: [...new Set(CREATOR_PROPERTIES.flatMap((p) => itemIds(e, p)).flatMap((q) => labelCache.get(q) ?? []))],
          basedOn: itemIds(e, "P144"),
          derivativeWorks: itemIds(e, "P4969"),
          soundtracks: itemIds(e, "P406"),
        });
      }
    }
    return out;
  }

  return { resolveByExternalIds, searchCandidates, getEntities };
}

const tokens = (s: string) => new Set(normalize(s).split(/[^\p{L}\p{N}]+/u).filter((t) => t.length >= 2));
const squash = (s: string) => normalize(s.replace(/\s*[([［【].*?[)\]］】]\s*/g, " ")).replace(/\s+/g, "");

/**
 * Picks the candidate whose class fits the work's medium, whose label is one of the work's titles and whose year is
 * within one of the work's (when both are known). Confidence: 0.9 year and creator, 0.75 year only, 0.6 creator only.
 * Null when nothing passes, or when neither a year nor a creator confirms the title.
 */
export function pickCandidate(
  work: { medium: Medium; title: string; originalTitle: string | null; creator: string; releaseYear: number | null },
  candidates: WikidataEntity[],
): { qid: string; confidence: number } | null {
  const classes = new Set(MEDIUM_CLASSES[work.medium]);
  const titles = new Set(titleKeys(work));
  const mine = tokens(work.creator);
  let best: { qid: string; confidence: number } | null = null;
  for (const c of candidates) {
    if (!c.instanceOf.some((q) => classes.has(q))) continue;
    if (!Object.values(c.labels).some((l) => titles.has(squash(l)))) continue;
    const bothYears = work.releaseYear !== null && c.year !== null;
    if (bothYears && Math.abs(work.releaseYear! - c.year!) > 1) continue;
    const creator = c.creators.some((name) => [...tokens(name)].some((t) => mine.has(t)));
    const confidence = bothYears && creator ? 0.9 : bothYears ? 0.75 : creator ? 0.6 : 0;
    if (confidence > (best?.confidence ?? 0)) best = { qid: c.id, confidence };
  }
  return best;
}

/**
 * BASED_ON for each (qid, basedOn) and (derivative, qid) pair where both ends are our works, SOUNDTRACK_OF for
 * (soundtrack album, qid). Confidence is the lower of the two works' resolution confidences.
 */
export function linksFromEntities(resolved: Map<string, { qid: string; confidence: number }>, entities: Map<string, WikidataEntity>): WorkLinkInput[] {
  const byQid = new Map<string, { workId: string; confidence: number }[]>();
  for (const [workId, r] of resolved) byQid.set(r.qid, [...(byQid.get(r.qid) ?? []), { workId, confidence: r.confidence }]);
  const out = new Map<string, WorkLinkInput>();
  const add = (from: { workId: string; confidence: number }, to: { workId: string; confidence: number }, relation: WorkLinkInput["relation"], sourceProperty: string) => {
    if (from.workId === to.workId) return;
    const key = `${from.workId}|${to.workId}|${relation}`;
    if (!out.has(key)) out.set(key, { fromWorkId: from.workId, toWorkId: to.workId, relation, sourceProperty, confidence: Math.min(from.confidence, to.confidence) });
  };
  const each = (workId: string, f: (e: WikidataEntity, me: { workId: string; confidence: number }) => void) => {
    const r = resolved.get(workId)!;
    const e = entities.get(r.qid);
    if (e) f(e, { workId, confidence: r.confidence });
  };
  const ids = [...resolved.keys()].sort();
  // the direct claim (P144) first, so a pair seen from both ends keeps the property that names it
  for (const id of ids) each(id, (e, me) => { for (const q of e.basedOn) for (const o of byQid.get(q) ?? []) add(me, o, "BASED_ON", "P144"); });
  for (const id of ids) each(id, (e, me) => { for (const q of e.derivativeWorks) for (const o of byQid.get(q) ?? []) add(o, me, "BASED_ON", "P4969"); });
  for (const id of ids) each(id, (e, me) => { for (const q of e.soundtracks) for (const o of byQid.get(q) ?? []) add(o, me, "SOUNDTRACK_OF", "P406"); });
  return [...out.values()].sort((a, b) => `${a.fromWorkId}|${a.toWorkId}|${a.relation}`.localeCompare(`${b.fromWorkId}|${b.toWorkId}|${b.relation}`));
}
