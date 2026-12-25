import type { CurationItem } from "./document";

/** Longest reason taken from the body when the one-line reason is empty (the editor's reason field holds 400). */
export const BODY_REASON_MAX = 300;

/** The body as plain text: markdown quote marks and emphasis gone, whitespace collapsed. */
function plain(s: string) {
  return s.replace(/^>\s*/gm, "").replace(/\*+/g, "").replace(/\s+/g, " ").trim();
}

/**
 * The reason taken from the body, for a work whose one-line reason is empty: the body's opening, cut at the last
 * sentence or line end that fits. Empty when there is no body.
 */
export function bodyReason(note: string): string {
  const text = plain(note);
  if (text.length <= BODY_REASON_MAX) return text;
  const head = text.slice(0, BODY_REASON_MAX);
  const cut = Math.max(...[". ", "! ", "? ", "다. ", "요. "].map((p) => head.lastIndexOf(p) + p.length - 1));
  return cut > BODY_REASON_MAX / 2 ? head.slice(0, cut).trim() : `${head.trimEnd()}…`;
}

/**
 * Why the person chose this work, as stored for MCP, taste and recommendations (exhibition_items.curator_note and the
 * CURATED taste signal): the one-line reason, or, when they wrote only the body, the body's opening.
 */
export function itemReason(item: Pick<CurationItem, "reason" | "note">): string | null {
  return item.reason.trim() || bodyReason(item.note) || null;
}
