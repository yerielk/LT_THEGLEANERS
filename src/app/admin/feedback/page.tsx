import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Link } from "next-view-transitions";
import { webActor } from "@/lib/services/web-actor";
import { canManageRequests } from "@/lib/services/work-requests";
import { listFeedbackForTeam, type FeedbackKind } from "@/lib/services/feedback";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Feedback" };

const KIND_KO: Record<FeedbackKind, string> = { BUG: "버그", IDEA: "제안", OTHER: "기타" };

const pad = (n: number) => String(n).padStart(2, "0");
function kst(iso: string) {
  const d = new Date(new Date(iso).getTime() + 9 * 3600_000);
  return `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** The team's inbox of "개발자에게 피드백" notes. Admins only on a deployment (LECTA_ADMIN_USER_IDS). */
export default async function FeedbackPage() {
  const actor = await webActor();
  if (!canManageRequests(actor)) notFound();
  const notes = await listFeedbackForTeam(actor);
  return (
    <div className="wrap" style={{ paddingBottom: 120 }}>
      <header className="page-head intro-stack">
        <p className="caption">Team</p>
        <h1 className="display">Feedback.</h1>
        <p className="muted" style={{ maxWidth: "40em" }}>
          작품 신청 창의 ‘개발자에게 피드백’으로 들어온 의견이에요. 최근 200건까지 최신순으로 보여요. <Link href="/admin/requests" className="text-btn">작품 신청 보기</Link>
        </p>
      </header>
      {notes.length === 0 ? <p className="muted">아직 들어온 피드백이 없어요.</p> : (
        <ul className="admin-requests">
          {notes.map((f) => (
            <li key={f.id} className="admin-feedback">
              <p className="caption" style={{ margin: 0 }}>{KIND_KO[f.kind]} / {f.author} / {kst(f.createdAt)}{f.page && <> / <Link href={f.page} className="text-btn">{f.page}</Link></>}</p>
              <p className="request-note">{f.message}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
