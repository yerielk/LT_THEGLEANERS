export type Rect = { left: number; top: number; width: number; height: number };
export type Size = { width: number; height: number };
export type Point = [x: number, y: number];

const PAD = 8; // space between the target and its frame
const GAP = 32; // least space between the hole and the box
const MARGIN = 16; // space kept between the box and the screen edge
const CORNER = 16; // the line never meets the box closer than this to a rounded corner

/** How far the box sits from the hole. Grows with the screen, so the box keeps to the middle area at any height. */
const reach = (view: Size) => Math.max(80, view.height / 2 - 226);

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, Math.max(min, max)));

/** The lit hole: the target plus a little air, cut off at the screen edge so its frame stays visible. */
export function spotlight(target: Rect, view: Size): Rect {
  const left = clamp(target.left - PAD, 2, view.width - 2);
  const top = clamp(target.top - PAD, 2, view.height - 2);
  const right = clamp(target.left + target.width + PAD, left, view.width - 2);
  const bottom = clamp(target.top + target.height + PAD, top, view.height - 2);
  return { left, top, width: right - left, height: bottom - top };
}

/** How far it is from a rectangle's middle to its edge when heading in direction (ux, uy). */
const toEdge = (size: Size, ux: number, uy: number) => Math.min(size.width / 2 / Math.abs(ux), size.height / 2 / Math.abs(uy));

/**
 * From the hole, head straight for the middle of the screen and put the box `reach` away, never past the middle.
 * `stretch` multiplies that distance, for a target far out in a corner.
 * Where that would still cover the hole (a small screen), move the box aside by the shortest way that fits.
 */
export function placeBox(hole: Rect, box: Size, view: Size, stretch = 1): { left: number; top: number; line: Point[] | null } {
  const right = hole.left + hole.width;
  const bottom = hole.top + hole.height;
  const maxLeft = view.width - MARGIN - box.width;
  const maxTop = view.height - MARGIN - box.height;

  const hx = hole.left + hole.width / 2, hy = hole.top + hole.height / 2;
  const dx = view.width / 2 - hx, dy = view.height / 2 - hy;
  const far = Math.hypot(dx, dy) || 1;
  const ux = dx / far, uy = dy / far;
  const travel = Math.min(far, toEdge(hole, ux, uy) + reach(view) * stretch + toEdge(box, ux, uy));
  let left = clamp(Math.round(hx + ux * travel - box.width / 2), MARGIN, maxLeft);
  let top = clamp(Math.round(hy + uy * travel - box.height / 2), MARGIN, maxTop);

  const clear = left >= right + GAP || left + box.width <= hole.left - GAP || top >= bottom + GAP || top + box.height <= hole.top - GAP;
  if (!clear) {
    const moves = [
      { left, top: bottom + GAP }, { left, top: hole.top - GAP - box.height },
      { left: right + GAP, top }, { left: hole.left - GAP - box.width, top },
    ].map((m) => ({
      ...m,
      far: Math.abs(m.left - left) + Math.abs(m.top - top),
      over: Math.max(0, MARGIN - m.left, m.left - maxLeft, MARGIN - m.top, m.top - maxTop),
    }));
    // nothing fits on a very small screen: take the move that leaves it the least, then pull it back in
    const best = moves.sort((a, b) => a.over - b.over || a.far - b.far)[0];
    left = clamp(best.left, MARGIN, maxLeft);
    top = clamp(best.top, MARGIN, maxTop);
  }
  // a line from the hole's middle must not land on a rounded corner of the box: slide the box until it lands on the side
  if (Math.abs(hx - left) < CORNER) left = clamp(hx - CORNER, MARGIN, maxLeft);
  else if (Math.abs(hx - left - box.width) < CORNER) left = clamp(hx + CORNER - box.width, MARGIN, maxLeft);
  return { left, top, line: connect(hole, { left, top, ...box }) };
}

/**
 * Level and upright lines only, with one corner at most. The line leaves from the middle of a side of the hole and
 * turns towards the box if the box is not straight ahead.
 */
function connect(hole: Rect, box: Rect): Point[] | null {
  const holeRight = hole.left + hole.width, holeBottom = hole.top + hole.height;
  const boxRight = box.left + box.width, boxBottom = box.top + box.height;
  const below = box.top >= holeBottom, above = boxBottom <= hole.top;
  const after = box.left >= holeRight, before = boxRight <= hole.left;
  const holeY = below ? holeBottom : hole.top, boxY = below ? box.top : boxBottom;
  const holeX = after ? holeRight : hole.left, boxX = after ? box.left : boxRight;

  const cx = hole.left + hole.width / 2, cy = hole.top + hole.height / 2;
  const bx = box.left + box.width / 2, by = box.top + box.height / 2;
  if (below || above) {
    if (cx >= box.left + CORNER && cx <= boxRight - CORNER) return [[cx, holeY], [cx, boxY]];
    if (cx < box.left - CORNER || cx > boxRight + CORNER) return [[cx, holeY], [cx, by], [cx < box.left ? box.left : boxRight, by]];
  }
  if (after || before) {
    if (cy >= box.top + CORNER && cy <= boxBottom - CORNER) return [[holeX, cy], [boxX, cy]];
    if (cy < box.top - CORNER || cy > boxBottom + CORNER) return [[holeX, cy], [bx, cy], [bx, cy < box.top ? box.top : boxBottom]];
  }

  // the hole's middle is level with a rounded corner of the box: join them where they face each other
  const x1 = Math.max(hole.left, box.left + CORNER), x2 = Math.min(holeRight, boxRight - CORNER);
  if ((below || above) && x1 < x2) return [[(x1 + x2) / 2, holeY], [(x1 + x2) / 2, boxY]];
  const y1 = Math.max(hole.top, box.top + CORNER), y2 = Math.min(holeBottom, boxBottom - CORNER);
  if ((after || before) && y1 < y2) return [[holeX, (y1 + y2) / 2], [boxX, (y1 + y2) / 2]];
  return null;
}
