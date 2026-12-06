"use client";
import { useEffect, useState } from "react";
import { Link } from "next-view-transitions";
import { MEDIUM_KO } from "@/components/WorkCover";
import { WorkImage } from "@/components/WorkImage";
import type { AdminWorkRequestView } from "@/lib/services/work-requests";
import type { WorkView } from "@/lib/services/works";

type Status = "PENDING" | "ADDED" | "DECLINED";
const TABS: { key: Status; label: string }[] = [{ key: "PENDING", label: "확인 중" }, { key: "ADDED", label: "등록됨" }, { key: "DECLINED", label: "등록 못 함" }];

// the same text on the server and in the browser (toLocaleString differs between the two and breaks hydration)
const pad = (n: number) => String(n).padStart(2, "0");
function kst(iso: string) {
  const d = new Date(new Date(iso).getTime() + 9 * 3600_000);
  return `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

async function call(input: string, init?: RequestInit) {
  const res = await fetch(input, { ...init, headers: { "content-type": "application/json" } });
  const body = await res.json();
  if (!res.ok) throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
  return body;
}

export function RequestsAdmin({ initial }: { initial: AdminWorkRequestView[] }) {
  const [status, setStatus] = useState<Status>("PENDING");
  const [requests, setRequests] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = (s: Status) => call(`/api/admin/work-requests?status=${s}`).then((b) => setRequests(b.requests)).catch((e) => setError(e.message));
  const switchTab = (s: Status) => { setStatus(s); setError(null); setDone(null); load(s); };

  async function resolve(r: AdminWorkRequestView, body: unknown) {
    setError(null); setDone(null);
    try {
      const out = await call(`/api/admin/work-requests/${r.id}`, { method: "POST", body: JSON.stringify(body) });
      setDone(out.work ? `‘${out.work.title}’으로 신청 ${out.resolved}건을 처리했어요.` : `‘${r.title}’ 신청을 반려했어요.`);
      await load(status);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      <div className="toggles" role="group" aria-label="Request status" style={{ marginBottom: 24 }}>
        {TABS.map((t) => <button key={t.key} type="button" className="toggle" aria-pressed={status === t.key} onClick={() => switchTab(t.key)}>{t.label}</button>)}
      </div>
      {error && <p className="notice error" role="alert">{error}</p>}
      {done && <p className="notice" role="status">{done}</p>}
      {requests.length === 0 ? <p className="muted">신청이 없어요.</p> : (
        <ul className="admin-requests">
          {requests.map((r) => <RequestCard key={r.id} r={r} onResolve={(body) => resolve(r, body)} />)}
        </ul>
      )}
    </>
  );
}

function RequestCard({ r, onResolve }: { r: AdminWorkRequestView; onResolve: (body: unknown) => Promise<void> }) {
  const [mode, setMode] = useState<"none" | "link" | "create" | "decline">("none");
  const [busy, setBusy] = useState(false);
  const run = async (body: unknown) => { setBusy(true); try { await onResolve(body); } finally { setBusy(false); } };
  return (
    <li className="admin-request">
      <div>
        <p className="caption" style={{ margin: 0 }}>{MEDIUM_KO[r.medium]} / {r.requester} / {kst(r.createdAt)}{r.sameCount > 0 && ` / 같은 신청 ${r.sameCount}건 더`}</p>
        <p className="h3" style={{ margin: "6px 0" }}>{r.title}</p>
        <p className="muted" style={{ margin: 0 }}>{[r.creator, r.releaseYear].filter(Boolean).join(", ") || "창작자·연도 없음"}</p>
        {r.note && <p className="request-note">{r.note}</p>}
        {r.status === "ADDED" && r.work && <p style={{ margin: "8px 0 0" }}><Link href={`/works/${r.work.id}`} className="text-btn">{r.work.title} 보기</Link></p>}
        {r.status === "DECLINED" && r.reply && <p className="muted" style={{ margin: "8px 0 0" }}>답: {r.reply}</p>}
      </div>
      {r.status === "PENDING" && (
        <div className="admin-actions">
          <div className="toggles" role="group" aria-label="Answer">
            <button type="button" className="toggle" aria-pressed={mode === "link"} onClick={() => setMode(mode === "link" ? "none" : "link")}>카탈로그에서 연결</button>
            <button type="button" className="toggle" aria-pressed={mode === "create"} onClick={() => setMode(mode === "create" ? "none" : "create")}>직접 등록</button>
            <button type="button" className="toggle" aria-pressed={mode === "decline"} onClick={() => setMode(mode === "decline" ? "none" : "decline")}>반려</button>
          </div>
          {mode === "link" && <LinkWork r={r} busy={busy} onPick={(workId) => run({ action: "link", workId })} />}
          {mode === "create" && <CreateWork r={r} busy={busy} onSubmit={(work) => run({ action: "create", work })} />}
          {mode === "decline" && <Decline busy={busy} onSubmit={(reply) => run({ action: "decline", reply })} />}
        </div>
      )}
    </li>
  );
}

function LinkWork({ r, busy, onPick }: { r: AdminWorkRequestView; busy: boolean; onPick: (workId: string) => void }) {
  const [q, setQ] = useState(r.title);
  const [found, setFound] = useState<WorkView[] | null>(null);
  useEffect(() => {
    if (!q.trim()) { setFound(null); return; }
    const ctl = new AbortController();
    const t = setTimeout(() => {
      const sp = new URLSearchParams({ q: q.trim(), medium: r.medium, limit: "6" });
      fetch(`/api/works?${sp}`, { signal: ctl.signal }).then((res) => res.json()).then((b) => setFound(b.works ?? [])).catch(() => {});
    }, 300);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q, r.medium]);
  return (
    <div className="admin-pane">
      <input className="input" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the catalog" />
      {found && found.length === 0 && <p className="muted" style={{ margin: 0 }}>카탈로그에 없어요. Browse의 외부 검색에서 + 로 추가하거나 직접 등록하세요.</p>}
      {found && found.length > 0 && (
        <ul className="admin-found">
          {found.map((w) => (
            <li key={w.id}>
              <span className="admin-thumb"><WorkImage work={w} mini /></span>
              <span><b>{w.title}</b><span className="caption"> {[w.creator, w.releaseYear].filter(Boolean).join(", ")}</span></span>
              <button type="button" className="btn btn-sm" disabled={busy} onClick={() => onPick(w.id)}>연결</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CreateWork({ r, busy, onSubmit }: { r: AdminWorkRequestView; busy: boolean; onSubmit: (work: Record<string, string>) => void }) {
  const [w, setW] = useState({ medium: r.medium as string, title: r.title, originalTitle: "", creator: r.creator ?? "", releaseYear: r.releaseYear ? String(r.releaseYear) : "", synopsis: "", artworkUrl: "", sourceUrl: "" });
  const set = (k: keyof typeof w) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setW({ ...w, [k]: e.target.value });
  return (
    <form className="admin-pane" onSubmit={(e) => { e.preventDefault(); onSubmit(w); }}>
      <label className="field"><span className="caption">종류</span>
        <select className="select" value={w.medium} onChange={set("medium")}>{Object.entries(MEDIUM_KO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </label>
      <label className="field"><span className="caption">제목</span><input className="input" required value={w.title} onChange={set("title")} /></label>
      <label className="field"><span className="caption">원제</span><input className="input" value={w.originalTitle} onChange={set("originalTitle")} /></label>
      <label className="field"><span className="caption">창작자</span><input className="input" required value={w.creator} onChange={set("creator")} /></label>
      <label className="field"><span className="caption">연도</span><input className="input" inputMode="numeric" value={w.releaseYear} onChange={set("releaseYear")} /></label>
      <label className="field"><span className="caption">소개 (태그 추론에 쓰여요)</span><textarea className="textarea" rows={3} value={w.synopsis} onChange={set("synopsis")} /></label>
      <label className="field"><span className="caption">이미지 주소 (https)</span><input className="input" type="url" value={w.artworkUrl} onChange={set("artworkUrl")} /></label>
      <label className="field"><span className="caption">원본 페이지 (https)</span><input className="input" type="url" value={w.sourceUrl} onChange={set("sourceUrl")} /></label>
      <button type="submit" className="btn btn-sm" disabled={busy || !w.title.trim() || !w.creator.trim()}>등록하고 알리기</button>
    </form>
  );
}

function Decline({ busy, onSubmit }: { busy: boolean; onSubmit: (reply: string) => void }) {
  const [reply, setReply] = useState("");
  return (
    <form className="admin-pane" onSubmit={(e) => { e.preventDefault(); onSubmit(reply); }}>
      <input className="input" maxLength={300} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="신청한 사람에게 보일 이유" aria-label="Reply" />
      <button type="submit" className="btn btn-sm" disabled={busy || !reply.trim()}>반려하고 알리기</button>
    </form>
  );
}
