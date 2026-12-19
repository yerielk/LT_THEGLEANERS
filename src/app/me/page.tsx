import type { Metadata } from "next";
import { Link } from "next-view-transitions";
import { listMine } from "@/lib/services/exhibitions";
import { webActor } from "@/lib/services/web-actor";
import { CurationCover, curationDisplayTitle } from "@/components/CurationCover";
import { MyCurationCard } from "@/components/MyCurationCard";
import { Avatar } from "@/components/Avatar";
import { getProfile } from "@/lib/services/profile";
import { EmptyState } from "@/components/States";
import { AuthButton } from "@/components/AuthButton";
import { getLibrary } from "@/lib/services/library";
import type { ExhibitionView } from "@/lib/services/exhibitions";
import { MyLibrary } from "./MyLibrary";
import { listMyWorkRequests, type WorkRequestView } from "@/lib/services/work-requests";
import { MEDIUM_KO } from "@/components/WorkCover";
import { SpotlightTour } from "@/components/tour/SpotlightTour";
import { myRoomsTour } from "@/lib/tour/steps";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "My rooms" };

function curationGrid(items: ExhibitionView[], temporary = false) {
  return <div className="my-cv-grid">
    {items.map((ex) => {
      const title = curationDisplayTitle(ex.title);
      const state = temporary ? "임시저장" : ex.visibility === "PUBLIC" ? "Public" : ex.visibility === "UNLISTED" ? "Link only" : "Private draft";
      const date = new Date(temporary ? ex.updatedAt : ex.createdAt).toLocaleDateString("ko-KR");
      return (
        <MyCurationCard key={ex.id} id={ex.id} title={title} temporary={temporary}
          meta={`${state} / ${date} / ${ex.items.length} works`}
          cover={<CurationCover number={ex.number} title={ex.title} works={ex.items} cover={ex.curationData?.coverPage} curator={ex.curationData?.curator || ex.ownerName} receipt />} />
      );
    })}
  </div>;
}

export default async function MePage() {
  const actor = await webActor();
  const [mine, library, requests, profile] = await Promise.all([listMine(actor), getLibrary(actor), listMyWorkRequests(actor), actor.kind === "user" ? getProfile(actor) : Promise.resolve(null)]);
  const completed = mine.filter((ex) => !ex.isInProgress);
  const temporary = mine.filter((ex) => ex.isInProgress);
  const curationsContent = (
    <>
      {completed.length === 0 ? (
        <EmptyState title="아직 만든 큐레이션이 없어요." body="템플릿을 고르고 작품과 감상을 담아 보세요. 에이전트가 MCP로 만든 초안도 여기에서 편집할 수 있어요." />
      ) : curationGrid(completed)}
    </>
  );
  const draftsContent = curationGrid(temporary, true);
  return (
    <div className="wrap" style={{ paddingBottom: 120 }}>
      <header className="me-head">
        <h1 className="display">My rooms.</h1>
        {profile ? (
          <div className="me-head-side">
            <Link href="/me/account" className="me-who" aria-label="계정 설정">
              <Avatar src={profile.avatarUrl} size={44} label={`${profile.name} 프로필 사진`} />
              <span><b>{profile.name}</b>{profile.handle && <small>@{profile.handle}</small>}</span>
            </Link>
            <div className="me-head-links">
              <Link className="btn-ghost" href="/me/account" data-tour="account-link">계정 설정</Link>
              <Link className="btn-ghost" href="/welcome?next=/me">좋아하는 작품 다시 고르기</Link>
            </div>
          </div>
        ) : (
          <div className="me-head-side">
            <p className="muted" style={{ margin: 0 }}>{actor.kind === "demo" ? `${actor.label}, 로그인하지 않으면 모든 저장이 하나의 데모 사용자에게 기록돼요.` : "로그인하면 내 큐레이션과 보관함을 관리할 수 있어요."}</p>
            {actor.kind !== "user" && <AuthButton user={null} />}
          </div>
        )}
      </header>
      <MyLibrary initialLibrary={library} canManage={!!actor.userId} curationsContent={curationsContent} draftsContent={draftsContent} draftCount={temporary.length} curationCount={mine.length} />
      {requests.requests.length > 0 && <WorkRequests requests={requests.requests} />}
      {actor.userId && <SpotlightTour key={actor.userId} tourId="me" userId={actor.userId} steps={myRoomsTour({ hasDrafts: temporary.length > 0, hasRequests: requests.requests.length > 0, hasAccount: !!profile })} />}
    </div>
  );
}

const REQUEST_STATUS: Record<WorkRequestView["status"], string> = { PENDING: "확인 중", ADDED: "등록됨", DECLINED: "등록 못 함" };

function WorkRequests({ requests }: { requests: WorkRequestView[] }) {
  return (
    <section id="requests" aria-labelledby="requests-title">
      <div className="shelf-head" data-tour="my-requests"><h2 id="requests-title" className="h3" style={{ margin: 0 }}>작품 신청</h2><span className="caption">운영진이 등록하면 알려 드려요</span></div>
      <ul className="request-list">
        {requests.map((r, i) => (
          <li key={r.id} data-tour={i === 0 ? "my-requests" : undefined}>
            <span className="request-status" data-status={r.status}>{REQUEST_STATUS[r.status]}</span>
            <span>
              <b>{r.title}</b>
              <span className="caption"> {[MEDIUM_KO[r.medium], r.creator, r.releaseYear].filter(Boolean).join(" / ")} / {new Date(r.createdAt).toLocaleDateString("ko-KR")}</span>
              {r.status === "DECLINED" && r.reply && <span className="caption request-reply">{r.reply}</span>}
            </span>
            {r.work && <Link href={`/works/${r.work.id}`} className="text-btn">보러 가기</Link>}
          </li>
        ))}
      </ul>
    </section>
  );
}
