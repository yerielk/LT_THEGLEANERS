"use client";
import { useState } from "react";
import { Check, Share } from "lucide-react";

/**
 * Share a curation as a link. The link preview (title, description, cover image) comes from the page's
 * Open Graph tags, so blogs, chats and SNS show the cover like a video thumbnail. A private draft has no preview.
 * Shown as an export icon; the result of the copy appears as a short caption under it.
 */
export function ShareCuration({ title, isDraft }: { title: string; isDraft: boolean }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function share() {
    const url = window.location.href.split(/[?#]/)[0];
    try {
      if (!isDraft && navigator.share && window.matchMedia("(pointer: coarse)").matches) { await navigator.share({ title, url }); return; }
      await navigator.clipboard.writeText(url); setState("copied");
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2400);
  }
  const tip = state === "copied" ? (isDraft ? "복사됨 (비공개)" : "링크 복사됨") : state === "failed" ? "복사 실패" : "공유";
  return (
    <button type="button" className={`icon-action${state !== "idle" ? " show-tip" : ""}`} onClick={share} data-tip={tip} aria-label={state === "idle" ? "링크 공유" : tip}>
      {state === "copied" ? <Check size={20} strokeWidth={1.6} aria-hidden /> : <Share size={20} strokeWidth={1.6} aria-hidden />}
    </button>
  );
}
