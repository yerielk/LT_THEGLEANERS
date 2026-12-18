/**
 * Title sizing for the search and swatch cards, done on the server so the card needs no script: the title is set at
 * the largest step of a fixed scale at which its words wrap into the box. The scale is fixed so cards side by side
 * share a few sizes instead of every title landing on its own odd size, and a short title is held to at most
 * two lines per two words so "겨울" stands large on one line instead of filling the box letter by letter.
 * Widths are estimates in em for Hahmlet 440 at -.02em (Hangul) and Bagnard (Latin), with a margin for safety.
 * The inner cover page measures in the browser with the same scale (lecta-core.js L.fitStep).
 */
export const TITLE_STEPS = {
  search: [24, 20, 17, 14.5, 12.5, 11, 9.6, 8.4, 7.4],
  swatch: [15, 13, 11.2, 9.8, 8.6, 7.6, 6.8, 6, 5.4],
} as const;
export const LINE_HEIGHT = 1.14;

const HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/;
function charEm(c: string): number {
  if (HANGUL.test(c)) return 0.98;
  if (/[A-Z]/.test(c)) return 0.76;
  if (/[a-z0-9]/.test(c)) return 0.56;
  if (/[.,'’:;!|()\-]/.test(c)) return 0.3;
  return 0.96; // other scripts, symbols: a full square
}
export const wordEm = (w: string) => [...w].reduce((n, c) => n + charEm(c), 0);

/** The step (in cqw of the card) for a title in a box boxW by boxH (also cqw). `tail` is extra em on the last line (the caret). */
export function fitTitle(title: string, steps: readonly number[], boxW: number, boxH: number, tail = 0): number {
  const words = title.trim().split(/\s+/).filter(Boolean);
  const maxLines = Math.max(2, Math.ceil(words.length / 2));
  const space = 0.24;
  for (const fs of steps) {
    const maxW = (boxW / fs) * 0.94;
    let lines = 1, run = 0, ok = true;
    words.forEach((w, i) => {
      const em = wordEm(w) + (i === words.length - 1 ? tail : 0);
      if (em > maxW) ok = false;
      if (run && run + space + em > maxW) { lines += 1; run = em; } else run += (run ? space : 0) + em;
    });
    if (ok && lines <= maxLines && lines * LINE_HEIGHT * fs * 1.06 <= boxH) return fs;
  }
  return steps[steps.length - 1];
}
