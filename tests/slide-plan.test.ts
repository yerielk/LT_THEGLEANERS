import { describe, expect, it } from "vitest";
import { DEFAULT_SLIDE_OPTIONS, MAX_SLIDES, parseSlideOptions, slidePlan, slideQuery } from "../src/lib/curation/slide-plan";

describe("slidePlan", () => {
  const o = DEFAULT_SLIDE_OPTIONS;
  it("puts the cover, every work and the closing link in order", () => {
    expect(slidePlan(3, o, true).map((s) => s.kind)).toEqual(["cover", "work", "work", "work", "end"]);
  });
  it("leaves the link out of a private draft", () => {
    expect(slidePlan(2, o, false).map((s) => s.kind)).toEqual(["cover", "work", "work"]);
  });
  it("stays within an Instagram carousel", () => {
    const plan = slidePlan(40, o, true);
    expect(plan).toHaveLength(MAX_SLIDES);
    expect(plan.at(-1)?.kind).toBe("end");
  });
  it("makes one picture for the cover alone, and cover plus list for the list", () => {
    expect(slidePlan(5, { ...o, compose: "cover" }, true)).toEqual([{ kind: "cover" }]);
    expect(slidePlan(5, { ...o, compose: "list", link: false }, true).map((s) => s.kind)).toEqual(["cover", "index"]);
    expect(slidePlan(5, { ...o, layout: "list" }, true).map((s) => s.kind)).toEqual(["cover", "index", "end"]);
  });
  it("reads its own query back and ignores unknown values", () => {
    const q = new URLSearchParams(slideQuery({ ...o, ratio: "9x16", theme: "dark", link: false }));
    expect(parseSlideOptions(q)).toEqual({ ...o, ratio: "9x16", theme: "dark", link: false });
    expect(parseSlideOptions(new URLSearchParams("ratio=3x2&compose=all"))).toEqual(o);
  });
});
