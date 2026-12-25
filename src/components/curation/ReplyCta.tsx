"use client";
import { Link } from "next-view-transitions";
import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

type CopyState = "idle" | "copied" | "manual";

/** Copies through a temporary selected textarea, for browsers and embedded views without the Clipboard API. */
function legacyCopy(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.cssText = "position:fixed;top:0;left:0;opacity:0;";
  document.body.appendChild(area);
  try {
    area.select();
    area.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

/**
 * What a visitor can do after reading someone's curation: make their own with AI, or copy a prompt that has their
 * AI answer this curation with one of theirs. The prompt is built on the server (lib/curation/reply-prompt). Copying
 * tries the Clipboard API, then execCommand, and if both fail shows the prompt selected so it can be copied by hand.
 */
export function ReplyCta({ prompt }: { prompt: string }) {
  const [state, setState] = useState<CopyState>("idle");
  const manual = useRef<HTMLTextAreaElement>(null);
  const reset = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (reset.current) clearTimeout(reset.current); }, []);
  useEffect(() => {
    if (state !== "manual") return;
    manual.current?.focus();
    manual.current?.select();
  }, [state]);

  async function copy() {
    if (reset.current) clearTimeout(reset.current);
    let ok = false;
    try {
      await navigator.clipboard.writeText(prompt);
      ok = true;
    } catch {
      ok = legacyCopy(prompt);
    }
    if (!ok) { setState("manual"); return; }
    setState("copied");
    reset.current = setTimeout(() => setState("idle"), 4000);
  }

  return (
    <section className="reply-cta" aria-labelledby="reply-cta-title">
      <div className="reply-cta-copy">
        <h2 id="reply-cta-title" className="h2">Answer with your own.</h2>
        <p>이 큐레이션이 마음에 들었다면 내 취향으로 답해 보세요. 프롬프트를 내 AI에 붙여 넣으면 이 전시를 읽고, 취향을 물은 뒤 내 전시 초안을 제안해요.</p>
      </div>
      <div className="reply-cta-actions">
        <Link className="btn" href="/#agents">나도 AI로 만들기</Link>
        <button type="button" className="btn btn-soft" onClick={copy}>
          {state === "copied" ? <Check size={17} strokeWidth={1.7} aria-hidden /> : <Copy size={17} strokeWidth={1.7} aria-hidden />}
          {state === "copied" ? "프롬프트를 복사했어요" : "내 취향으로 답하기"}
        </button>
      </div>
      <p className="caption reply-cta-status" role="status">
        {state === "copied" ? "복사했어요. 내 AI 대화창에 붙여 넣으세요." : state === "manual" ? "자동으로 복사하지 못했어요. 아래 프롬프트를 직접 복사해 주세요." : "버튼을 누르면 내 취향으로 답하는 프롬프트가 복사돼요. 내가 승인하기 전에는 아무것도 저장되지 않아요."}
      </p>
      {state === "manual" && (
        <textarea ref={manual} className="reply-cta-prompt" readOnly rows={8} value={prompt} aria-label="내 취향으로 답하는 프롬프트" onFocus={(e) => e.currentTarget.select()} />
      )}
    </section>
  );
}
