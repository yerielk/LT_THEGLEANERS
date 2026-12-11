"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";

export function DeleteTemporaryCurationButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    if (!window.confirm("Delete this temporary curation? This cannot be undone.")) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/curations/${id}`, { method: "DELETE" });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message ?? "Could not delete this temporary curation.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete this temporary curation.");
    } finally {
      setBusy(false);
    }
  }

  return <span style={{ display: "grid", justifyItems: "end", gap: 4 }}>
    <button className="btn-ghost" type="button" disabled={busy} onClick={() => void remove()} aria-label="Delete temporary curation">
      <Trash2 size={15} aria-hidden /> {busy ? "Deleting…" : "Delete"}
    </button>
    {error && <small role="status" style={{ color: "var(--warn, #9b3426)" }}>{error}</small>}
  </span>;
}
