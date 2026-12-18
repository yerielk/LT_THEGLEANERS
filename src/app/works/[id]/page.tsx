import { Link } from "next-view-transitions";
import { notFound } from "next/navigation";
import { getWork } from "@/lib/services/works";
import { getLineage } from "@/lib/services/lineage";
import { reactionState } from "@/lib/services/library";
import { webActor } from "@/lib/services/web-actor";
import { recordUserEvent } from "@/lib/services/user-events";
import { recordRecommendationClick } from "@/lib/services/recommendation-events";
import { Reactions } from "@/components/Reactions";
import { LectaError } from "@/lib/services/errors";
import { MEDIUM_KO, MEDIUM_LABEL } from "@/components/WorkCover";
import { WorkImage } from "@/components/WorkImage";
import { WorkDetailSelection } from "../WorkDetailSelection";
import { CurationRecommendations } from "@/app/discover/CurationRecommendations";
import { tagLabel } from "@/lib/recommendation/tags";
import { GENRE_BY_KEY } from "@/lib/genres";
import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { exhibitionItems, exhibitions } from "@/lib/schema";
import { MEDIA, type Medium as WorkMedium } from "@/lib/media";

export const dynamic = "force-dynamic";

type Medium = "CURATION" | WorkMedium;

// Search links only: no playback licence or provider API is involved.
const LISTEN = [
  { name: "Spotify", url: (q: string) => `https://open.spotify.com/search/${encodeURIComponent(q)}` },
  { name: "Apple Music", url: (q: string) => `https://music.apple.com/search?term=${encodeURIComponent(q)}` },
  { name: "YouTube Music", url: (q: string) => `https://music.youtube.com/search?q=${encodeURIComponent(q)}` },
];

export default async function WorkPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; medium?: string; via?: string; ex?: string; mv?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  let w;
  try { w = await getWork(id); } catch (e) { if (e instanceof LectaError && e.code === "WORK_NOT_FOUND") notFound(); throw e; }
  const appearsIn = await getDb()
    .select({ id: exhibitions.id, title: exhibitions.title })
    .from(exhibitionItems)
    .innerJoin(exhibitions, eq(exhibitions.id, exhibitionItems.exhibitionId))
    .where(and(eq(exhibitionItems.workId, id), eq(exhibitions.visibility, "PUBLIC")))
    .orderBy(asc(exhibitions.number));
  const lineage = await getLineage([id]);
  const query = typeof sp.q === "string" ? sp.q.slice(0, 80) : "";
  const requestedMedium = sp.medium;
  const requestedWorkMedium = MEDIA.find((candidate) => candidate === requestedMedium);
  const medium: Medium = requestedMedium === "CURATION" ? "CURATION" : requestedWorkMedium ?? w.medium;
  const discoverParams = new URLSearchParams();
  if (query) discoverParams.set("q", query);
  discoverParams.set("medium", medium);
  const returnHref = medium === "CURATION" ? `/curation?${discoverParams.toString()}` : `/discover?${discoverParams.toString()}`;
  const actor = await webActor();
  // This page is dynamic with no loading.js, so <Link> prefetch never renders it: one render is one visit.
  await recordUserEvent(actor, { type: "WORK_VIEWED", targetType: "WORK", targetId: w.id, props: sp.via === "recommendation" ? { via: "recommendation" } : {} });
  if (sp.via === "recommendation" && typeof sp.ex === "string" && typeof sp.mv === "string") {
    await recordRecommendationClick(actor, { exhibitionId: sp.ex.slice(0, 64), workId: w.id, modelVersion: sp.mv.slice(0, 64) });
  }
  const reactions = await reactionState("WORK", w.id, actor);
  const work = { id: w.id, title: w.title, originalTitle: w.originalTitle, creator: w.creator, medium: w.medium, releaseYear: w.releaseYear, coverTone: w.coverTone, artwork: w.artwork };
  return (
    <>
      <div className="wrap work-detail">
        <div className="wd-art" data-medium={w.medium} style={{ maxWidth: w.artwork ? Math.round(w.artwork.width * 1.5) : undefined, justifySelf: "center", width: "100%" }}><WorkImage work={w} vt={`work-${w.id}`} eager /></div>
        <div className="wd-body">
          <p className="caption"><Link href={returnHref} className="linkish">{MEDIUM_LABEL[w.medium]}</Link></p>
          <h1 className="display">{w.title}</h1>
          {w.originalTitle && <p className="serif" style={{ fontSize: 26, fontStyle: "italic", margin: "0 0 8px", fontFamily: "var(--kserif)" }}>{w.originalTitle}</p>}
          <p style={{ fontSize: 15, margin: "0 0 20px" }}>{w.creator}{w.releaseYear ? `, ${w.releaseYear}` : ""}</p>
          <p className="lede">{w.synopsis}</p>
          <div style={{ display: "flex", gap: 22, flexWrap: "wrap", alignItems: "center", margin: "28px 0 8px" }}>
            <WorkDetailSelection work={work} query={query} medium={medium} />
            <Reactions targetType="WORK" targetId={w.id} initial={reactions} />
          </div>
          <dl className="wd-meta">
            <dt>Medium</dt><dd>{MEDIUM_KO[w.medium]}</dd>
            {w.genres.length > 0 && <><dt>Genre</dt><dd>{w.genreKeys.length > 0
              ? w.genreKeys.map((k, i) => <span key={k}>{i ? ", " : ""}<Link className="linkish" href={`/discover?medium=${w.medium}&genre=${k}`}>{GENRE_BY_KEY[k].ko}</Link></span>)
              : w.genres.map((g, i) => <span key={g}>{i ? ", " : ""}<Link className="linkish" href={`/discover?medium=${w.medium}&q=${encodeURIComponent(g)}`}>{g}</Link></span>)}<br />
              {w.medium === "BOOK" && w.source.name !== "Lecta editorial"
                ? <span className="muted" style={{ fontSize: 12.5 }}>Claude가 제목과 소개글로 분류한 장르예요.</span>
                : w.medium === "EXHIBITION" && w.genreKeys.length > 0
                  ? <span className="muted" style={{ fontSize: 12.5 }}>전시 제목으로 짐작한 장르예요.</span>
                  : <span className="muted" style={{ fontSize: 12.5 }}>{w.source.name}에 적힌 장르예요.</span>}</dd></>}
            <dt>Taste</dt><dd>{w.tags.map((t, i) => <span key={t.key}>{i ? ", " : ""}<Link className="linkish" href={`/discover?medium=${w.medium}&tag=${encodeURIComponent(t.key)}`}>{tagLabel(t.key)}</Link></span>)}<br /><span className="muted" style={{ fontSize: 12.5 }}>{w.tags.every((t) => t.provenance === "HUMAN_CURATED") ? "Lecta 팀의 큐레이션 해석이에요." : "줄거리, 장르, 같은 창작자의 작품에서 자동으로 추정한 해석이에요."} 작품에 대한 사실이 아닙니다.</span></dd>
            {lineage.length > 0 && <><dt>Lineage</dt><dd>{lineage.map((l, i) => <span key={l.workId}>{i ? ", " : ""}<Link className="linkish" href={`/works/${l.workId}`}>{l.title}</Link> ({l.relationLabel})</span>)}<br /><span className="muted" style={{ fontSize: 12.5 }}>Wikidata에 기록된 원작과 각색 관계예요.</span></dd></>}
            {w.medium === "TRACK" && w.album && <><dt>Album</dt><dd>{w.album}</dd></>}
            {(w.medium === "ALBUM" || w.medium === "TRACK") && <><dt>Listen</dt><dd>{LISTEN.map((service, i) => <span key={service.name}>{i ? ", " : ""}<a className="linkish" href={service.url(`${w.title} ${w.creator}`)} target="_blank" rel="noreferrer">{service.name}</a></span>)}<br /><span className="muted" style={{ fontSize: 12.5 }}>각 서비스의 검색 결과로 이동해요.</span></dd></>}
            <dt>Metadata</dt><dd>{w.source.name} ({w.metadataStatus}){w.source.url && <> / <a className="linkish" href={w.source.url} target="_blank" rel="noreferrer">원본 페이지 ↗</a></>}{w.source.attribution && <><br /><span className="muted" style={{ fontSize: 12.5 }}>{w.source.attribution}</span></>}</dd>
            {w.artwork && <><dt>Image</dt><dd>Official artwork, © its rights holder. {w.artwork.sourcePage && <a className="linkish" href={w.artwork.sourcePage} target="_blank" rel="noreferrer">Source</a>}</dd></>}
            {appearsIn.length > 0 && <><dt>On view in</dt><dd>{appearsIn.map((e, i) => <span key={e.id}>{i ? ", " : ""}<Link className="linkish" href={`/exhibitions/${e.id}`}>{e.title}</Link></span>)}</dd></>}
          </dl>
        </div>
      </div>
      <CurationRecommendations
        query={query}
        medium={medium}
        matchQuery={query.trim() || w.tags.map((tag) => tagLabel(tag.key)).join(" ")}
        selectedWorkId={w.id}
        detail
      />
    </>
  );
}
