import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

/* the cover page's line breaking, run outside the browser: lecta-core.js only needs a window to attach to */
type Core = {
  splitLines: (t: string, n: number, latin: number) => string[];
  coverLines: (t: string, o: { W: number; H: number; lh?: number; latin?: number; max?: number; same?: boolean; cap?: number }) => string[];
  emWidth: (s: string, latin: number) => number;
};
function core(): Core {
  const win: Record<string, unknown> = { LectaPalette: {}, LectaSamples: { SETS: { A: {} } }, location: { search: "" }, innerWidth: 1440, innerHeight: 900, URLSearchParams };
  win.window = win; win.Array = Array; win.Math = Math; win.String = String;
  runInNewContext(readFileSync("public/curation/shared/lecta-core.js", "utf8"), win);
  return win.Lecta as Core;
}
const TITLES = ["겨울", "다시, 봄", "겨울에 다시 보는 영화", "잠들기 전에 한 곡씩 듣고 싶은 노래들의 목록", "Aftersun 이후의 여름", "2024년의 책 10권", "After the Last Scene", "Songs for the Long Drive Home After Midnight", "Fin", "사랑, 그리고 (아마도) 이별"];

describe("cover title lines", () => {
  const L = core();
  it("keeps every word whole and in order, for any title", () => {
    for (const t of TITLES) for (const box of [{ W: 1300, H: 500 }, { W: 350, H: 400 }]) {
      for (const same of [true, false]) {
        const lines = L.coverLines(t, { ...box, latin: 0.45, max: 6, same });
        expect(lines.join(" ")).toBe(t.trim().split(/\s+/).join(" "));
        expect(lines.every((l) => l.length > 0)).toBe(true);
      }
    }
  });
  it("sets a short title on one line and breaks a long one", () => {
    expect(L.coverLines("겨울", { W: 1300, H: 500 })).toEqual(["겨울"]);
    expect(L.coverLines("잠들기 전에 한 곡씩 듣고 싶은 노래들의 목록", { W: 1300, H: 500 }).length).toBeGreaterThan(1);
    expect(L.coverLines("잠들기 전에 한 곡씩 듣고 싶은 노래들의 목록", { W: 350, H: 400, max: 6 }).length).toBeGreaterThanOrEqual(3);
  });
  it("balances lines so no line is far wider than the rest", () => {
    const ls = L.splitLines("Songs for the Long Drive Home After Midnight", 3, 0.4);
    const w = ls.map((l) => L.emWidth(l, 0.4));
    expect(Math.max(...w) / Math.min(...w)).toBeLessThan(1.6);
  });
  it("measures Hangul wider than Latin letter for letter", () => {
    expect(L.emWidth("겨울", 0.4)).toBeGreaterThan(L.emWidth("ab", 0.4) * 2);
  });
});
