"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Globe, Link2, Lock, type LucideIcon } from "lucide-react";

type Choice = "PUBLIC" | "UNLISTED" | "DRAFT";
const OPTIONS: { id: Choice; label: string; hint: string; Icon: LucideIcon }[] = [
  { id: "PUBLIC", label: "공개", hint: "누구나 보고, 목록과 추천에도 나와요", Icon: Globe },
  { id: "UNLISTED", label: "링크 공유", hint: "링크가 있는 사람만 볼 수 있어요", Icon: Link2 },
  { id: "DRAFT", label: "비공개", hint: "나만 볼 수 있어요", Icon: Lock },
];

/**
 * Owner-only switch for who can open the curation. One short trigger shows the current choice; the three options
 * and what each means open in a small menu, so the action bar stays on one line. Saving is automatic.
 */
export function VisibilityControl({ id, visibility }: { id: string; visibility: string }) {
  const current: Choice = visibility === "PUBLIC" ? "PUBLIC" : visibility === "UNLISTED" ? "UNLISTED" : "DRAFT";
  const [value, setValue] = useState<Choice>(current);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  const root = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", esc); };
  }, [open]);

  async function choose(next: Choice) {
    setOpen(false);
    if (next === value || pending) return;
    const prev = value; setValue(next); setError("");
    const res = await fetch(`/api/curations/${id}/visibility`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ visibility: next }) });
    if (!res.ok) { setValue(prev); setError("바꾸지 못했어요. 다시 시도해 주세요."); return; }
    start(() => router.refresh());
  }

  const now = OPTIONS.find((o) => o.id === value)!;
  return (
    <span ref={root} className="visibility-control">
      <button type="button" className="visibility-trigger" data-tour="curation-visibility" aria-haspopup="true" aria-expanded={open} aria-label={`공개 범위: ${now.label}`} disabled={pending} onClick={() => setOpen((o) => !o)}>
        <now.Icon size={16} strokeWidth={1.6} aria-hidden />
        <span>{now.label}</span>
        <ChevronDown size={14} strokeWidth={1.6} aria-hidden className="visibility-chevron" />
      </button>
      {open && (
        <span className="visibility-menu" role="radiogroup" aria-label="공개 범위">
          {OPTIONS.map((o) => (
            <button key={o.id} type="button" role="radio" aria-checked={value === o.id} className="visibility-option" onClick={() => choose(o.id)}>
              <o.Icon size={16} strokeWidth={1.6} aria-hidden />
              <span><b>{o.label}</b><small>{o.hint}</small></span>
            </button>
          ))}
        </span>
      )}
      {error && <span className="caption visibility-error" role="status">{error}</span>}
    </span>
  );
}
