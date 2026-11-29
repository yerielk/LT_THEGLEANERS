"use client";
import { useState } from "react";

/**
 * Share a curation as a link. The link preview (title, description, cover image) comes from the page's
 * Open Graph tags, so blogs, chats and SNS show the cover like a video thumbnail. A private draft has no preview.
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
  return (
    <button type="button" className="btn-ghost" onClick={share} title={isDraft ? "비공개 초안이라 다른 사람에게는 열리지 않고, 표지 미리보기도 보이지 않아요" : "링크를 붙여 넣으면 표지가 미리보기로 떠요"}>
      {state === "copied" ? (isDraft ? "복사됨 (비공개 초안)" : "링크 복사됨") : state === "failed" ? "복사 실패" : "Share"}
    </button>
  );
}
