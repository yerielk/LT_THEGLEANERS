"use client";

import { useEffect, useRef, useState } from "react";
import { Link, useTransitionRouter } from "next-view-transitions";
import { AuthButton } from "../AuthButton";
import { EditorTour } from "@/components/tour/EditorTour";
import { markJustMade } from "@/lib/tour/seen";
import { useSelection } from "@/lib/selection";
import { curationWork } from "@/lib/curation/view";
import type { CurationDocument } from "@/lib/curation/document";

export function CurationEditor({ initial, id, version, number, isInProgress = false, canWrite, curator = "", tourUserId }: {
  initial?: CurationDocument; id?: string; version?: number; number?: number; isInProgress?: boolean; canWrite: boolean; curator?: string;
  /** Set where the first-visit tour may open: a new curation, for a signed-in user. */
  tourUserId?: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [works, setWorks] = useState<number | null>(null); // null until the editor has opened
  const selection = useSelection();
  const router = useTransitionRouter();
  const ready = useRef(false);
  const initialized = useRef(false);
  const current = useRef({ initial, id, version, number, isInProgress, curator, selection });
  current.current = { initial, id, version, number, isInProgress, curator, selection };

  useEffect(() => {
    function initialize() {
      const props = current.current;
      if (!ready.current || initialized.current || (!props.initial && !props.selection.ready)) return;
      initialized.current = true;
      const document = props.initial ?? { title: "", subtitle: "", intro: "", curator: props.curator.slice(0, 60), template: "the-spread", accentIndex: null, coverPage: null, card: null, page: null, typography: null,
        items: props.selection.items.map(curationWork) };
      frame.current?.contentWindow?.postMessage({ type: "lecta:editor:init", document, id: props.id, version: props.version, number: props.number, isInProgress: props.isInProgress }, location.origin);
    }
    const receive = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow) return;
      if (event.data?.type === "lecta:editor:ready") { ready.current = true; initialize(); }
      if (event.data?.type === "lecta:editor:works") setWorks(Number(event.data.count) || 0);
      if (event.data?.type === "lecta:editor:exit") router.push("/me");
      if (event.data?.type === "lecta:editor:saved" && /^ex_[a-zA-Z0-9_-]+$/.test(event.data.id)) {
        window.history.replaceState(window.history.state, "", `/exhibitions/${event.data.id}/edit`);
      }
      if (event.data?.type === "lecta:editor:done" && /^ex_[a-zA-Z0-9_-]+$/.test(event.data.id)) {
        // Works carried in the tray are now in this curation.
        if (!current.current.initial) current.current.selection.clear();
        // the first time it is saved as finished, also when it was resumed from the drafts
        if (!current.current.initial || current.current.isInProgress) markJustMade(event.data.id);
        router.push(`/exhibitions/${event.data.id}`);
      }
    };
    window.addEventListener("message", receive);
    initialize();
    return () => window.removeEventListener("message", receive);
  }, [selection.ready]);

  if (!canWrite) return <div className="wrap intro-stack" style={{ paddingBlock: "64px 120px" }}>
    <h1 className="display">Create a curation.</h1>
    <p className="lede">로그인하고 좋아하는 작품으로 나만의 큐레이션을 만들어 보세요.</p>
    <AuthButton user={null} /><Link href="/discover" className="btn-ghost">작품 둘러보기</Link>
  </div>;

  return <div className="curation-editor-shell">
    <iframe ref={frame} src="/curation/curation-editor-v5.html?service=1" title="큐레이션 편집기" className="curation-editor-frame" />
    {tourUserId && works !== null && <EditorTour frame={frame} userId={tourUserId} works={works} />}
  </div>;
}
