"use client";
import { useState } from "react";
import { Bookmark, Heart } from "lucide-react";
import { SaveControl } from "@/components/SaveControl";

type State = { liked: boolean; saved: boolean; likes: number; canReact: boolean };

/** Like and save buttons for a work or a curation. A like feeds taste; a save keeps it on the person's shelf. */
/**
 * `variant="icon"` draws bare icons (heart with its count, bookmark) to sit beside other icon actions such as share;
 * the label shows as a caption on hover.
 */
export function Reactions({ targetType, targetId, initial, variant = "button", tourTarget }: { targetType: "WORK" | "CURATION"; targetId: string; initial: State; variant?: "button" | "icon"; tourTarget?: string }) {
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState<"like" | "save" | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function send(kind: "like") {
    if (!state.canReact) { setNote("로그인하면 좋아요와 저장을 쓸 수 있어요."); return; }
    setBusy(kind);
    setNote(null);
    try {
      const res = await fetch("/api/me/likes", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ targetType, targetId }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message ?? "failed");
      setState((s) => ({ ...s, liked: body.liked, likes: body.likes }));

    } catch {
      setNote("지금은 반영하지 못했어요. 잠시 후 다시 눌러 주세요.");
    } finally {
      setBusy(null);
    }
  }

  if (variant === "icon") return (
    <span className="reactions reactions-icon">
      <button type="button" className="icon-action" data-tour={tourTarget} aria-pressed={state.liked} disabled={busy === "like"} onClick={() => send("like")} aria-label={state.liked ? "좋아요 취소" : "좋아요"} data-tip={state.liked ? "좋아요 취소" : "좋아요"}>
        <Heart size={21} strokeWidth={1.55} aria-hidden />{state.likes > 0 && <span className="icon-action-count">{state.likes}</span>}
      </button>
      <SaveControl targetType={targetType} targetId={targetId} initialSaved={state.saved} canSave={state.canReact} className="icon-action" menuWhenSaved onSavedChange={(saved) => setState((s) => ({ ...s, saved }))}
        ariaLabel={(saved) => saved ? "보관 해제" : "보관하기"} tip={(saved) => saved ? "보관됨" : "보관"}>
        <Bookmark size={20} strokeWidth={1.6} aria-hidden />
      </SaveControl>
      {note && <span className="reaction-note" role="status">{note}</span>}
    </span>
  );

  return (
    <span className="reactions">
      <button type="button" className={`reaction ${targetType === "WORK" ? "work-like" : ""}`} aria-pressed={state.liked} disabled={busy === "like"} onClick={() => send("like")} aria-label={state.liked ? "좋아요 취소" : "좋아요"}>
        <Heart size={16} aria-hidden />{targetType === "WORK" ? state.likes : state.likes > 0 ? state.likes : "Like"}
      </button>
      <SaveControl targetType={targetType} targetId={targetId} initialSaved={state.saved} canSave={state.canReact} className="reaction save-control-button" allowMove onSavedChange={(saved) => setState((s) => ({ ...s, saved }))} label="Save" savedLabel="Saved" />
      {note && <span className="reaction-note" role="status">{note}</span>}
    </span>
  );
}
