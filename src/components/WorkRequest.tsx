"use client";
import { useEffect, useRef, useState } from "react";
import { Link } from "next-view-transitions";
import { usePathname } from "next/navigation";
import { MessageSquarePlus, X } from "lucide-react";
import { AuthButton } from "./AuthButton";
import { MEDIUM_KO } from "./WorkCover";
import { MEDIA, type Medium } from "@/lib/media";
import type { WorkRequestView } from "@/lib/services/work-requests";

const OPEN_EVENT = "lecta:request-work";
const ORDER: Medium[] = ["FILM", "SERIES", "BOOK", "ALBUM", "TRACK", "PERFORMANCE", "EXHIBITION"];

/** Opens the request popup from anywhere, e.g. under a search that found nothing. */
export function openWorkRequest(prefill: { title?: string; medium?: string } = {}) {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: prefill }));
}

const asMedium = (m: string | undefined): Medium | null => (m && (MEDIA as readonly string[]).includes(m) ? (m as Medium) : null);

/**
 * "찾는 작품이 없나요?" — a round button that follows the visitor. It opens a small form that asks the team to add a
 * work, and tells the requester when the team has answered. A second tab sends feedback about the app to the team.
 */
export function WorkRequestButton({ signedIn }: { signedIn: boolean }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [answers, setAnswers] = useState<WorkRequestView[]>([]);
  const [shown, setShown] = useState<WorkRequestView[]>([]);
  const [form, setForm] = useState({ medium: "FILM" as Medium, title: "", creator: "", releaseYear: "", note: "" });
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"request" | "feedback">("request");
  const title = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!signedIn) return;
    fetch("/api/me/work-requests").then((r) => (r.ok ? r.json() : null)).then((b: { requests: WorkRequestView[] } | null) => {
      if (b) setAnswers(b.requests.filter((r) => r.unread));
    }).catch(() => {});
  }, [signedIn, path]);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<{ title?: string; medium?: string }>).detail ?? {};
      setForm((f) => ({ ...f, title: detail.title?.slice(0, 120) ?? f.title, medium: asMedium(detail.medium) ?? f.medium }));
      setState("idle");
      setError(null);
      setTab("request");
      setOpen(true);
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    if (tab === "request") title.current?.focus();
    // answers read here are marked seen; they stay on screen until the popup closes
    if (answers.length) {
      setShown(answers);
      setAnswers([]);
      fetch("/api/me/work-requests", { method: "PATCH" }).catch(() => {});
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (!panel.current?.contains(t) && !t.closest(".request-fab")) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pointerdown", onDown); };
  }, [open]);

  if (path.startsWith("/welcome")) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    setError(null);
    try {
      const res = await fetch("/api/me/work-requests", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(form) });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message ?? "신청하지 못했어요. 잠시 후 다시 시도해 주세요.");
      setState("sent");
    } catch (err) {
      setError((err as Error).message);
      setState("idle");
    }
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });
  const close = () => { setOpen(false); setShown([]); };

  return (
    <>
      {!open && answers.length > 0 && (
        <button type="button" className="request-bubble" onClick={() => setOpen(true)}>
          신청한 작품에 답이 왔어요
        </button>
      )}
      <button type="button" className="request-fab" data-tour="request" aria-expanded={open} aria-controls="work-request-panel" onClick={() => (open ? close() : setOpen(true))}
        aria-label={answers.length ? `작품 신청, 새 답 ${answers.length}개` : "찾는 작품이 없나요? 작품 신청"} title="찾는 작품이 없나요?">
        {open ? <X size={22} aria-hidden /> : <MessageSquarePlus size={22} aria-hidden />}
        {!open && answers.length > 0 && <span className="dot" aria-hidden>{answers.length}</span>}
      </button>
      {open && (
        <div ref={panel} id="work-request-panel" className="request-panel" role="dialog" aria-labelledby="work-request-title">
          <div className="request-head">
            <h2 id="work-request-title" className="h3">{tab === "request" ? "찾는 작품이 없나요?" : "개발자에게 피드백"}</h2>
            <button type="button" className="request-close" onClick={close} aria-label="닫기"><X size={18} aria-hidden /></button>
          </div>
          <div className="request-tabs" role="tablist" aria-label="보낼 내용">
            <button type="button" role="tab" aria-selected={tab === "request"} onClick={() => setTab("request")}>작품 신청</button>
            <button type="button" role="tab" aria-selected={tab === "feedback"} onClick={() => setTab("feedback")}>개발자에게 피드백</button>
          </div>
          {shown.length > 0 && (
            <ul className="request-answers" aria-label="신청한 작품의 답">
              {shown.map((r) => (
                <li key={r.id}>
                  {r.status === "ADDED" && r.work ? (
                    <>‘{r.title}’이(가) 등록됐어요. <Link href={`/works/${r.work.id}`} className="text-btn" onClick={close}>보러 가기</Link></>
                  ) : r.status === "ADDED" ? (
                    <>‘{r.title}’이(가) 등록됐어요.</>
                  ) : (
                    <>‘{r.title}’은(는) 등록하지 못했어요{r.reply ? `: ${r.reply}` : "."}</>
                  )}
                </li>
              ))}
            </ul>
          )}
          {tab === "feedback" ? (
            signedIn ? <FeedbackForm page={path} /> : (
              <>
                <p className="muted request-lede">로그인하면 Lecta를 만드는 사람들에게 버그나 아이디어를 바로 전할 수 있어요.</p>
                <AuthButton user={null} />
              </>
            )
          ) : !signedIn ? (
            <>
              <p className="muted request-lede">로그인하면 Lecta에 없는 작품을 신청할 수 있어요. 등록되면 여기서 알려 드려요.</p>
              <AuthButton user={null} />
            </>
          ) : state === "sent" ? (
            <>
              <p className="notice" role="status">‘{form.title.trim()}’을(를) 신청했어요. 등록되면 여기서 알려 드릴게요.</p>
              <div className="request-actions">
                <button type="button" className="btn btn-sm" onClick={() => { setForm({ ...form, title: "", creator: "", releaseYear: "", note: "" }); setState("idle"); }}>하나 더 신청하기</button>
                <Link href="/me#requests" className="text-btn" onClick={close}>내 신청 보기</Link>
              </div>
            </>
          ) : (
            <form onSubmit={submit} className="request-form">
              <p className="muted request-lede">검색해도 안 나오는 작품을 알려 주세요. 운영진이 확인해 등록하고 알려 드려요.</p>
              <label className="field"><span className="caption">종류</span>
                <select className="select" value={form.medium} onChange={set("medium")}>
                  {ORDER.map((m) => <option key={m} value={m}>{MEDIUM_KO[m]}</option>)}
                </select>
              </label>
              <label className="field"><span className="caption">제목 (필수)</span>
                <input ref={title} className="input" required maxLength={120} value={form.title} onChange={set("title")} placeholder="예: 밤양갱" />
              </label>
              <div className="request-row">
                <label className="field"><span className="caption">창작자</span>
                  <input className="input" maxLength={120} value={form.creator} onChange={set("creator")} placeholder="감독, 작가, 가수" />
                </label>
                <label className="field request-year"><span className="caption">연도</span>
                  <input className="input" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={form.releaseYear} onChange={set("releaseYear")} placeholder="2024" />
                </label>
              </div>
              <label className="field"><span className="caption">메모</span>
                <textarea className="textarea" rows={2} maxLength={500} value={form.note} onChange={set("note")} placeholder="링크나 찾는 데 도움이 될 내용" />
              </label>
              {error && <p className="notice error" role="alert">{error}</p>}
              <div className="request-actions">
                <button type="submit" className="btn btn-sm" disabled={state === "sending" || !form.title.trim()}>{state === "sending" ? "신청하는 중…" : "신청하기"}</button>
                <Link href="/me#requests" className="text-btn" onClick={close}>내 신청 보기</Link>
              </div>
            </form>
          )}
        </div>
      )}
    </>
  );
}

const FEEDBACK_KINDS = [{ key: "BUG", label: "버그" }, { key: "IDEA", label: "제안" }, { key: "OTHER", label: "기타" }] as const;

/** "개발자에게 피드백": a note about the app itself, sent with the page the person is on. */
function FeedbackForm({ page }: { page: string }) {
  const [kind, setKind] = useState<(typeof FEEDBACK_KINDS)[number]["key"]>("BUG");
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { box.current?.focus(); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    setError(null);
    try {
      const res = await fetch("/api/me/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, message, page }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message ?? "보내지 못했어요. 잠시 후 다시 시도해 주세요.");
      setState("sent");
    } catch (err) {
      setError((err as Error).message);
      setState("idle");
    }
  }

  if (state === "sent") {
    return (
      <>
        <p className="notice" role="status">피드백을 보냈어요. 고마워요!</p>
        <div className="request-actions">
          <button type="button" className="btn btn-sm" onClick={() => { setMessage(""); setState("idle"); }}>하나 더 보내기</button>
        </div>
      </>
    );
  }

  return (
    <form onSubmit={submit} className="request-form">
      <p className="muted request-lede">불편한 점, 버그, 있었으면 하는 기능을 알려 주세요. 개발팀이 직접 읽어요.</p>
      <div className="toggles" role="group" aria-label="피드백 종류">
        {FEEDBACK_KINDS.map((k) => <button key={k.key} type="button" className="toggle" aria-pressed={kind === k.key} onClick={() => setKind(k.key)}>{k.label}</button>)}
      </div>
      <label className="field"><span className="caption">내용 (필수)</span>
        <textarea ref={box} className="textarea" rows={4} required maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)}
          placeholder={kind === "BUG" ? "어떤 화면에서 무엇을 했을 때 어떻게 됐는지" : "자유롭게 적어 주세요"} />
      </label>
      {error && <p className="notice error" role="alert">{error}</p>}
      <div className="request-actions">
        <button type="submit" className="btn btn-sm" disabled={state === "sending" || !message.trim()}>{state === "sending" ? "보내는 중…" : "보내기"}</button>
      </div>
    </form>
  );
}
