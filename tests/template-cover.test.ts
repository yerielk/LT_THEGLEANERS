import { describe, expect, it } from "vitest";
import { cardColour, cardCover } from "../src/lib/curation/card-cover";
import { coverPageSchema } from "../src/lib/curation/document";
import { caretColour, colourLabel, nearestMaterial, recommendColours } from "../src/lib/curation/material";
import { TITLE_STEPS, fitTitle } from "../src/lib/curation/title-fit";

describe("search and swatch covers", () => {
  it("reads the template, mode and colour for the card", () => {
    expect(cardCover({ style: "search" }, 2)).toEqual({ style: "search", image: null, mode: "light", color: null, auto: false });
    expect(cardCover({ style: "swatch", mode: "dark", color: "#D84315" })).toEqual({ style: "swatch", image: null, mode: "dark", color: "#D84315", auto: false });
    expect(cardCover({ style: "swatch", color: "red" }).color).toBeNull();
  });
  it("mixes shape, mode and colour by number when the author picked none", () => {
    const faces = [1, 2, 3, 4].map((n) => cardCover(null, n));
    expect(faces.map((f) => `${f.style}/${f.mode}`)).toEqual(["search/light", "swatch/dark", "search/dark", "swatch/light"]);
    const recs = [{ hex: "#01579B" }, { hex: "#BF360C" }, { hex: "#33691E" }];
    expect([3, 4, 5].map((n) => cardColour(cardCover(null, n), recs, n))).toEqual(["#01579B", "#BF360C", "#33691E"]);
    // a shape, mode or colour the author picked is kept
    expect(cardCover({ style: "type", outer: "swatch" }, 2).mode).toBe("light");
    expect(cardCover({ style: "type", mode: "light" }, 2).mode).toBe("light");
    expect(cardColour(cardCover({ style: "type", outer: "swatch" }, 4), recs, 4)).toBe("#01579B");
    expect(cardColour(cardCover({ style: "type", color: "#D84315" }, 4), recs, 4)).toBe("#D84315");
  });
  it("shows search or swatch outside whenever there is no photo, whatever the cover page is", () => {
    expect(cardCover(null, 3).style).toBe("search");
    expect(cardCover(null, 4).style).toBe("swatch");
    expect(cardCover({ style: "template" }, 1).style).toBe("search");
    expect(cardCover({ style: "photo", image: null }, 2).style).toBe("swatch");
    expect(cardCover({ style: "editorial" }, 2).style).toBe("swatch");
    expect(cardCover({ style: "type", outer: "search" }, 2).style).toBe("search");
    expect(cardCover({ style: "swatch", outer: "search" }, 1).style).toBe("swatch");
    expect(cardCover({ style: "typeset", image: { src: "/x" } }).style).toBe("photo");
  });
  it("never shows an uploaded photo on a type only cover", () => {
    expect(cardCover({ style: "search", plain: true, image: { src: "/api/curation-assets/a" } }).style).toBe("search");
  });
  it("keeps mode and colour in the schema and refuses a bad code", () => {
    expect(coverPageSchema.parse({ style: "swatch", mode: "dark", color: "#1B5E20" })).toMatchObject({ mode: "dark", color: "#1B5E20" });
    expect(() => coverPageSchema.parse({ style: "swatch", color: "1B5E20" })).toThrow();
  });
  it("snaps colours to named Material swatches", () => {
    expect(nearestMaterial("#455A64")).toEqual({ hex: "#455A64", name: "Blue Grey 700" });
    expect(nearestMaterial("#1c4a23").name).toBe("Green 900");
    expect(colourLabel("#d84315")).toEqual({ hex: "#D84315", name: "Deep Orange 800" });
    expect(colourLabel("#123457").name).toBe("");
  });
  it("recommends one colour per hue, with a fallback", () => {
    const recs = recommendColours(["#1c4a23", "#1b5e20", "#d84315", "#263238"]);
    expect(recs.map((r) => r.name)).toEqual(["Green 900", "Deep Orange 800", "Blue Grey 900"]);
    expect(recommendColours([])).toEqual([{ hex: "#455A64", name: "Blue Grey 700" }]);
  });
  it("keeps the caret readable", () => {
    expect(caretColour("#1B5E20", true)).toMatch(/^rgb/);
    expect(caretColour("#D84315", true)).toBe("#D84315");
    expect(caretColour("#FFF9C4", false)).toMatch(/^rgb/);
  });
  it("sets short titles large and long titles small, within the scale", () => {
    const short = fitTitle("겨울", TITLE_STEPS.search, 84, 53);
    const long = fitTitle("잠들기 전에 한 곡씩 듣고 싶은 노래들의 목록", TITLE_STEPS.search, 84, 53);
    expect(short).toBe(24);
    expect(long).toBeLessThan(short);
    expect(TITLE_STEPS.search).toContain(long);
    expect(fitTitle("가".repeat(80), TITLE_STEPS.swatch, 84, 23)).toBe(5.4);
  });
});
