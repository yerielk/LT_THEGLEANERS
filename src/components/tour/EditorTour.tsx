"use client";
import { useCallback, useState, type RefObject } from "react";
import { markTourSeen } from "@/lib/tour/seen";
import { EDITOR_REASON_TOUR, editorTour } from "@/lib/tour/steps";
import { SpotlightTour, type TourEnd } from "./SpotlightTour";

type EditorWindow = Window & { LectaEditor?: { showForTour?: (part: string | null) => void } };

/**
 * The tour of a new curation's editor. Started without any work, it leaves out the "why this work" step and
 * shows that one by itself once the first work is in. Skipping the tour skips that step too.
 */
export function EditorTour({ frame, userId, works }: { frame: RefObject<HTMLIFrameElement | null>; userId: string; works: number }) {
  const [hasWorks] = useState(works > 0);
  const [steps] = useState(() => editorTour({ hasWorks }));
  const [over, setOver] = useState(false);
  const show = useCallback((part: string | null) => (frame.current?.contentWindow as EditorWindow | null)?.LectaEditor?.showForTour?.(part), [frame]);
  const end = (how: TourEnd) => {
    if (how === "skipped" || (how === "done" && hasWorks)) markTourSeen("editor-reason", userId);
    setOver(true);
  };

  if (!over) return <SpotlightTour key="editor" tourId="editor" userId={userId} steps={steps} frame={frame} onStep={show} onEnd={end} />;
  if (!works) return null;
  return <SpotlightTour key="editor-reason" tourId="editor-reason" userId={userId} steps={EDITOR_REASON_TOUR} frame={frame} onStep={show} />;
}
