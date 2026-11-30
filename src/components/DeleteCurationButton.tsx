"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

/** Two-step delete for a curation in My rooms: the first press asks, the second deletes. */
export function DeleteCurationButton({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true); setError(null);
    try {
      const res = await fetch(`/api/exhibitions/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
      }
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  if (!asking) {
    return (
      <button type="button" className="btn-ghost delete-curation" onClick={() => setAsking(true)} aria-label={`Delete ${title}`}>
        Delete
      </button>
    );
  }
  return (
    <span className="delete-curation-confirm" role="group" aria-label={`Delete ${title}?`}>
      <span className="caption">삭제하면 되돌릴 수 없어요.</span>
      <button type="button" className="btn btn-sm btn-danger" onClick={remove} disabled={busy}>{busy ? "Deleting…" : "Delete"}</button>
      <button type="button" className="btn-ghost" onClick={() => { setAsking(false); setError(null); }} disabled={busy}>Cancel</button>
      {error && <span className="notice error" role="alert">{error}</span>}
    </span>
  );
}
