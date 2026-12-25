import { Link } from "next-view-transitions";
import { notFound } from "next/navigation";
import { getExhibition } from "@/lib/services/exhibitions";
import { webActor } from "@/lib/services/web-actor";
import { reactionState } from "@/lib/services/library";
import { Reactions } from "@/components/Reactions";
import { LectaError } from "@/lib/services/errors";
import { wallFor } from "@/lib/design";
import type { CSSProperties } from "react";
import { RecommendationPanel } from "@/components/RecommendationPanel";
import { CurationReader } from "@/components/curation/CurationReader";
import { PenLine } from "lucide-react";
import { ShareCuration } from "@/components/curation/ShareCuration";
import { VisibilityControl } from "@/components/curation/VisibilityControl";
import { ReplyCta } from "@/components/curation/ReplyCta";
import { replyExhibitionPrompt } from "@/lib/curation/reply-prompt";
import { siteUrl } from "@/lib/deployment";
import { curationView } from "@/lib/curation/view";
import { ANONYMOUS } from "@/lib/services/actor";
import type { Metadata } from "next";
import { SpotlightTour } from "@/components/tour/SpotlightTour";
import { OTHER_CURATION_TOUR, OWN_CURATION_TOUR } from "@/lib/tour/steps";

export const dynamic = "force-dynamic";

/** Title and description for shared links. The cover image comes from opengraph-image.tsx next to this page. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  try {
    const ex = await getExhibition(id, ANONYMOUS);
    const doc = curationView(ex);
    const description = (doc.subtitle || doc.intro || ex.description || "").replace(/\s+/g, " ").trim().slice(0, 160) || `${doc.items.length} works curated on Lecta`;
    const by = doc.curator || ex.ownerName;
    return {
      title: doc.title,
      description,
      openGraph: { type: "article", title: doc.title, description, siteName: "Lecta", authors: by ? [by] : undefined },
      twitter: { card: "summary_large_image", title: doc.title, description },
      // link-only curations open for whoever has the link but stay out of search engines
      robots: ex.visibility === "UNLISTED" ? { index: false, follow: false } : undefined,
    };
  } catch {
    // drafts and missing curations share nothing about themselves
    return { title: "Curation", robots: { index: false } };
  }
}

export default async function ExhibitionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const actor = await webActor();
  let ex;
  try {
    ex = await getExhibition(id, actor);
  } catch (e) {
    if (e instanceof LectaError && e.code === "EXHIBITION_NOT_FOUND") notFound();
    if (e instanceof LectaError && (e.code === "UNAUTHORIZED" || e.code === "FORBIDDEN")) {
      return (
        <div className="wrap" style={{ paddingBlock: "64px 120px" }}>
          <h1 className="display">Private draft.</h1>
          <p className="lede">이 큐레이션은 비공개 초안이라 만든 사람만 볼 수 있어요.</p>
          <Link className="btn btn-ghost" href="/discover">작품 검색</Link>
        </div>
      );
    }
    throw e;
  }
  const reactions = await reactionState("CURATION", ex.id, actor);
  const shared = ex.visibility === "PUBLIC" || ex.visibility === "UNLISTED";
  return (
    <>
      {saved && ex.isOwner && <div className="wrap"><p className="notice" role="status" style={{ margin: "12px 0" }}>초안을 저장했어요. 새로고침해도 그대로 남아 있어요.</p></div>}
      {/* every curation opens in its template, older ones without a stored document included (curationView fills it from the catalog) */}
      <>
        <div className="wrap curation-reader-actions">
          {ex.isOwner ? <Link className="btn-ghost" href="/me">My rooms</Link> : <Link className="btn-ghost" href="/curations">All curations</Link>}
          {ex.isOwner && !ex.isEditorial ? <VisibilityControl id={ex.id} visibility={ex.visibility} /> : <span className="caption">{ex.isOwner ? "Editorial curation" : `Curated by ${ex.curationData?.curator || ex.ownerName}`}</span>}
          <span className="curation-reader-edit">
            {shared && <Reactions targetType="CURATION" targetId={ex.id} initial={reactions} variant="icon" tourTarget={ex.isOwner ? undefined : "curation-like"} />}
            <ShareCuration id={ex.id} title={ex.title} isDraft={!shared} works={ex.items.length} />
            {ex.isOwner && <Link className="icon-action" href={`/exhibitions/${ex.id}/edit`} aria-label="큐레이션 편집" data-tip="편집" data-tour="curation-edit"><PenLine size={18} strokeWidth={1.7} aria-hidden /></Link>}
          </span>
        </div>
        <CurationReader document={curationView(ex)} />
      </>
      <div className="wrap" style={{ "--room": wallFor(ex.number).hex } as CSSProperties}>
        <RecommendationPanel exhibitionId={ex.id} canAdd={ex.isOwner} />
        {/* a visitor's next step, on public and link-only curations alike; the owner has the editor instead */}
        {!ex.isOwner && shared && <ReplyCta prompt={replyExhibitionPrompt({ id: ex.id, title: ex.title, siteUrl: siteUrl() })} />}
      </div>
      {actor.userId && (ex.isOwner
        ? <SpotlightTour key="own" tourId="curation-own" userId={actor.userId} steps={OWN_CURATION_TOUR} justMade={ex.id} />
        : <SpotlightTour key="other" tourId="curation-other" userId={actor.userId} steps={OTHER_CURATION_TOUR} />)}
    </>
  );
}
