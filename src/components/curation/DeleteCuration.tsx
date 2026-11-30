"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

/** Owner-only. Deleting is permanent, so the first press only asks; the second press deletes. No browser dialog. */
export function DeleteCuration({ id, title }: { id: string; title: string }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [, start] = useTransition();
  const router = useRouter();

  async function remove() {
    setBusy(true); setError("");
    try {
      const res = await fetch(`/api/curations/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      start(() => router.refresh());
    } catch {
      setBusy(false);
      setError("삭제하지 못했어요. 다시 시도해 주세요.");
    }
  }

  if (!asking) {
    return <button type="button" className="text-btn delete-curation" onClick={() => setAsking(true)} aria-label={`Delete ${title}`}>Delete</button>;
  }
  return (
    <span className="delete-curation-confirm" role="group" aria-label={`Delete ${title}`}>
      <span className="caption" aria-live="polite">{error || "삭제하면 되돌릴 수 없어요."}</span>
      <button type="button" className="text-btn delete-curation" onClick={remove} disabled={busy} autoFocus>{busy ? "Deleting…" : "Delete"}</button>
      <button type="button" className="text-btn" onClick={() => { setAsking(false); setError(""); }} disabled={busy}>Cancel</button>
    </span>
  );
}
