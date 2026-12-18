"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Link } from "next-view-transitions";
import { Check, Trash2, X } from "lucide-react";

/**
 * A curation in My rooms, shown by its cover. Edit, View and delete float over the cover on hover;
 * delete asks once on the cover itself before it removes anything.
 */
export function MyCurationCard({ id, title, meta, cover, temporary, style }: {
  id: string; title: string; meta: string; cover: ReactNode; temporary: boolean; style?: CSSProperties;
}) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const href = temporary ? `/exhibitions/${id}/edit` : `/exhibitions/${id}`;

  async function remove() {
    setBusy(true); setError("");
    try {
      const res = await fetch(temporary ? `/api/curations/${encodeURIComponent(id)}` : `/api/exhibitions/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
      }
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <article className={`my-cv${asking ? " is-asking" : ""}`} style={style}>
      <Link href={href} className="my-cv-cover" style={{ viewTransitionName: `room-${id}` }} aria-label={`${title}, open`}>{cover}</Link>
      {asking ? (
        <div className="my-cv-ask" role="group" aria-label={`${title} 삭제`}>
          <span>삭제하면 되돌릴 수 없어요</span>
          <span className="my-cv-ask-actions">
            <button type="button" aria-label="삭제" title="삭제" className="danger" disabled={busy} onClick={() => void remove()}><Check size={16} strokeWidth={2} aria-hidden /></button>
            <button type="button" aria-label="취소" title="취소" disabled={busy} onClick={() => { setAsking(false); setError(""); }}><X size={16} strokeWidth={1.8} aria-hidden /></button>
          </span>
          {error && <small role="alert">{error}</small>}
        </div>
      ) : (
        <div className="my-cv-actions">
          <Link href={`/exhibitions/${id}/edit`}>{temporary ? "Continue" : "Edit"}</Link>
          {!temporary && <Link href={`/exhibitions/${id}`}>View</Link>}
          <button type="button" className="icon" aria-label={`Delete ${title}`} title="Delete" onClick={() => setAsking(true)}><Trash2 size={15} strokeWidth={1.6} aria-hidden /></button>
        </div>
      )}
      <Link href={href} className="my-cv-title">{title}</Link>
      <span className="my-cv-meta">{meta}</span>
    </article>
  );
}
