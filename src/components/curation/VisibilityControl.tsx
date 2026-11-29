"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

type Choice = "PUBLIC" | "UNLISTED" | "DRAFT";
const OPTIONS: { id: Choice; label: string; hint: string }[] = [
  { id: "PUBLIC", label: "공개", hint: "누구나 볼 수 있고 All curations와 추천에도 나와요" },
  { id: "UNLISTED", label: "링크 공유", hint: "링크가 있는 사람만 볼 수 있어요. 목록과 검색에는 나오지 않아요" },
  { id: "DRAFT", label: "비공개", hint: "나만 볼 수 있어요" },
];

/** Owner-only switch for who can open the curation. Saving is automatic; this only decides who sees it. */
export function VisibilityControl({ id, visibility }: { id: string; visibility: string }) {
  const current: Choice = visibility === "PUBLIC" ? "PUBLIC" : visibility === "UNLISTED" ? "UNLISTED" : "DRAFT";
  const [value, setValue] = useState<Choice>(current);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  async function choose(next: Choice) {
    if (next === value || pending) return;
    const prev = value; setValue(next); setError("");
    const res = await fetch(`/api/curations/${id}/visibility`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ visibility: next }) });
    if (!res.ok) { setValue(prev); setError("바꾸지 못했어요. 다시 시도해 주세요."); return; }
    start(() => router.refresh());
  }
  const hint = OPTIONS.find((o) => o.id === value)!.hint;
  return (
    <span className="visibility-control" role="radiogroup" aria-label="공개 범위" title={error || hint}>
      {OPTIONS.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} className={value === o.id ? "on" : ""} disabled={pending} onClick={() => choose(o.id)}>{o.label}</button>
      ))}
      <span className="caption visibility-hint" aria-live="polite">{error || hint}</span>
    </span>
  );
}
