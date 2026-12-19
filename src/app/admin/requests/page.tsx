import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Link } from "next-view-transitions";
import { webActor } from "@/lib/services/web-actor";
import { canManageRequests, listWorkRequestsForTeam } from "@/lib/services/work-requests";
import { RequestsAdmin } from "./RequestsAdmin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Work requests" };

/** The team's inbox of "찾는 작품이 없어요" requests. Admins only on a deployment (LECTA_ADMIN_USER_IDS). */
export default async function WorkRequestsPage() {
  const actor = await webActor();
  if (!canManageRequests(actor)) notFound();
  const pending = await listWorkRequestsForTeam("PENDING", actor);
  return (
    <div className="wrap" style={{ paddingBottom: 120 }}>
      <header className="page-head intro-stack">
        <p className="caption">Team</p>
        <h1 className="display">Work requests.</h1>
        <p className="muted" style={{ maxWidth: "40em" }}>
          검색에 없는 작품 신청이에요. 카탈로그에 있는 작품을 연결하거나 직접 등록하면 신청한 사람에게 알림이 가요. 같은 작품의 다른 신청도 함께 처리돼요.
          외부 검색에서 찾을 수 있는 작품은 Browse에서 + 로 먼저 추가한 뒤 연결하세요.
          {" "}<Link href="/admin/feedback" className="text-btn">개발자 피드백 보기</Link>
        </p>
      </header>
      <RequestsAdmin initial={pending} />
    </div>
  );
}
