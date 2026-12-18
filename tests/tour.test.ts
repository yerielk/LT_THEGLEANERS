import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { placeBox, spotlight } from "../src/lib/tour/placement";
import { hasSeenTour, markTourSeen, resetTours, withoutTourReset } from "../src/lib/tour/seen";
import { editorTour, homeTour, myRoomsTour } from "../src/lib/tour/steps";

const BOX = { width: 320, height: 140 };
const DESKTOP = { width: 1440, height: 900 };

describe("tour placement", () => {
  it("sits on the way from the target to the middle of the screen, always equally far", () => {
    // straight up from a bar at the bottom: 224px is the distance on a 900px tall screen
    const p = placeBox({ left: 395, top: 810, width: 650, height: 76 }, BOX, DESKTOP);
    expect([p.left, p.top]).toEqual([560, 810 - 224 - BOX.height]);
    expect(p.line).toEqual([[720, 810], [720, 586]]);

    // towards the lower right from a search bar, on the line between the two middles
    const hole = { left: 55, top: 88, width: 696, height: 62 };
    const q = placeBox(hole, BOX, DESKTOP);
    const x = q.left + BOX.width / 2 - 403, y = q.top + BOX.height / 2 - 119;
    expect(y / x).toBeCloseTo((450 - 119) / (720 - 403), 1);
    // the line leaves the middle of the bar and turns once
    const middle = q.top + BOX.height / 2;
    expect(q.line).toEqual([[403, 150], [403, middle], [q.left, middle]]);
  });

  it("runs level from the middle of a target at mid-height", () => {
    const p = placeBox({ left: 55, top: 223, width: 250, height: 454 }, BOX, DESKTOP);
    expect(p.line).toEqual([[305, 450], [p.left, 450]]);
    expect(p.left).toBe(305 + 224);
  });

  it("keeps the line off a rounded corner of the box", () => {
    const p = placeBox({ left: 320, top: 714, width: 62, height: 62 }, BOX, { width: 390, height: 844 }, 2);
    expect(p.line).toEqual([[351, 714], [351, p.top + BOX.height]]);
    expect(p.left + BOX.width - 351).toBeGreaterThanOrEqual(16);
  });

  it("never goes past the middle of the screen", () => {
    const p = placeBox({ left: 55, top: 626, width: 280, height: 214 }, BOX, { width: 390, height: 844 });
    expect([p.left, p.top]).toEqual([35, 352]);
  });

  it.each([900, 720])("turns a single square corner to a target off to the side (%ipx tall)", (height) => {
    const hole = { left: 1358, top: height - 82, width: 68, height: 68 };
    const p = placeBox(hole, BOX, { width: 1440, height });
    expect(p.line!.length).toBeLessThanOrEqual(3);
    for (let i = 1; i < p.line!.length; i++) {
      const [from, to] = [p.line![i - 1], p.line![i]];
      expect(from[0] === to[0] || from[1] === to[1]).toBe(true);
    }
    expect(p.left + BOX.width).toBeLessThan(hole.left);
  });

  it("comes closer to the middle when stretched", () => {
    const hole = { left: 1358, top: 818, width: 68, height: 68 };
    const usual = placeBox(hole, BOX, DESKTOP);
    const p = placeBox(hole, BOX, DESKTOP, 2);
    expect(p.left).toBeLessThan(usual.left);
    expect(p.top).toBeLessThan(usual.top);
    expect(p.left).toBeGreaterThan(560); // a centred box
    expect(p.line).toHaveLength(3);
  });

  it("moves aside only as far as needed when the target is in the middle", () => {
    const p = placeBox({ left: 9, top: 88, width: 185, height: 380 }, BOX, { width: 390, height: 844 });
    expect([p.left, p.top]).toEqual([35, 500]);
    expect(p.line).toEqual([[101.5, 468], [101.5, 500]]);
  });

  it("keeps the box on screen when no side has room", () => {
    const view = { width: 390, height: 600 };
    const p = placeBox({ left: 10, top: 60, width: 370, height: 480 }, BOX, view);
    expect(p.left).toBeGreaterThanOrEqual(16);
    expect(p.top).toBeGreaterThanOrEqual(16);
    expect(p.left + BOX.width).toBeLessThanOrEqual(view.width - 16);
    expect(p.top + BOX.height).toBeLessThanOrEqual(view.height - 16);
    expect(p.line).toBeNull();
  });

  it("cuts the lit hole off at the screen edge", () => {
    expect(spotlight({ left: 0, top: 850, width: 100, height: 200 }, DESKTOP)).toEqual({ left: 2, top: 842, width: 106, height: 56 });
  });
});

describe("tour seen record", () => {
  const memory = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } };
  };

  it("is kept per user and per tour; a reset clears all of one user's tours", () => {
    const store = memory();
    markTourSeen("discover", "a", store);
    expect(hasSeenTour("discover", "a", store)).toBe(true);
    expect(hasSeenTour("discover", "b", store)).toBe(false);
    expect(hasSeenTour("home", "a", store)).toBe(false);
    markTourSeen("home", "a", store);
    markTourSeen("home", "b", store);
    store.setItem("lecta.other:a", "kept");
    resetTours("a", store);
    expect(hasSeenTour("discover", "a", store)).toBe(false);
    expect(hasSeenTour("home", "a", store)).toBe(false);
    expect(hasSeenTour("home", "b", store)).toBe(true);
    expect(store.getItem("lecta.other:a")).toBe("kept");
  });

  it("counts as seen when storage is blocked", () => {
    const blocked = () => { throw new Error("blocked"); };
    expect(hasSeenTour("discover", "a", { getItem: blocked, setItem: blocked, removeItem: blocked, key: blocked, length: 0 })).toBe(true);
  });

  it("removes only ?tour=reset from the address", () => {
    expect(withoutTourReset("http://x/discover?medium=BOOK&tour=reset")).toBe("http://x/discover?medium=BOOK");
    expect(withoutTourReset("http://x/discover?tour=other")).toBeNull();
    expect(withoutTourReset("http://x/discover")).toBeNull();
  });
});

describe("tour steps", () => {
  const targets = (steps: { target: string }[]) => steps.map((s) => s.target);

  it("follows what the home page shows", () => {
    expect(targets(homeTour({ personalised: true, mcpOAuth: true }))).toEqual(["home-entrance", "home-picks", "home-ai"]);
    expect(targets(homeTour({ personalised: false, mcpOAuth: true }))).toEqual(["home-entrance", "home-choose", "home-ai"]);
    expect(homeTour({ personalised: true, mcpOAuth: true })[2].text).toContain("링크만 붙여 넣으면");
    expect(homeTour({ personalised: true, mcpOAuth: false })[2].text).toContain("키를 만들어");
  });

  it("leaves out My rooms steps that have nothing to point at", () => {
    expect(targets(myRoomsTour({ hasDrafts: false, hasRequests: false, hasAccount: false }))).toEqual(["library-tabs", "library-folders", "library-create"]);
    expect(targets(myRoomsTour({ hasDrafts: true, hasRequests: true, hasAccount: true }))).toEqual(["library-tabs", "library-drafts", "library-folders", "my-requests", "account-link", "library-create"]);
  });

  it("asks why this work only once the new curation has a work", () => {
    expect(targets(editorTour({ hasWorks: true }))).toEqual(["editor-search", "editor-reason", "editor-design", "editor-save"]);
    expect(targets(editorTour({ hasWorks: false }))).toEqual(["editor-search", "editor-design", "editor-save"]);
  });

  it("points only at parts the editor page has", () => {
    const page = readFileSync("public/curation/curation-editor-v5.html", "utf8");
    for (const target of targets(editorTour({ hasWorks: true }))) expect(page).toContain(`data-tour="${target}"`);
  });
});
