import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { TAGS, TAG_CATEGORIES, extractTagsFromText } from "../src/lib/recommendation/tags";
import { curationDocumentSchema } from "../src/lib/curation/document";

const require = createRequire(import.meta.url);
require("../public/curation/shared/lecta-palette.js");
type Set = { paper: string; ink: string; accent: string; names: string[] };
const P = (globalThis as unknown as { LectaPalette: {
  hydrate: (p: { hex: string; weight: number }[]) => unknown[];
  materialSet: (sw: unknown[], mode: string, seed: number) => Set;
  contrast: (a: number[], b: number[]) => number; hexToRgb: (h: string) => number[];
} }).LectaPalette;

describe("tag vocabulary", () => {
  it("has unique keys and every browser group is filled", () => {
    expect(new Set(TAGS.map((t) => t.key)).size).toBe(TAGS.length);
    for (const c of TAG_CATEGORIES) expect(TAGS.filter((t) => t.category === c.key).length).toBeGreaterThanOrEqual(5);
    expect(TAGS.every((t) => TAG_CATEGORIES.some((c) => c.key === t.category))).toBe(true);
  });
  it("reads settings and forms from free text", () => {
    const keys = extractTagsFromText("비 오는 밤, 바다로 가는 로드무비. 실화라서 더 아팠다").map((m) => m.key);
    expect(keys).toEqual(expect.arrayContaining(["rain", "night", "sea", "road_movie", "true_story"]));
  });
  it("does not read a setting out of an unrelated word", () => {
    expect(extractTagsFromText("섬세한 연출과 산책 장면").map((m) => m.key)).not.toContain("sea");
  });
});

describe("Material colour sets for the typographic covers", () => {
  const palettes = [
    [{ hex: "#2f5d8a", weight: 0.5 }, { hex: "#e0875a", weight: 0.3 }, { hex: "#0f2540", weight: 0.2 }],
    [{ hex: "#9e2b25", weight: 0.6 }, { hex: "#e6e2dc", weight: 0.4 }],
    [{ hex: "#1b1b1d", weight: 0.7 }, { hex: "#e8e8e8", weight: 0.3 }],
    [{ hex: "#f2c36b", weight: 0.8 }, { hex: "#173f3a", weight: 0.2 }],
  ];
  for (const mode of ["modern", "bold"]) {
    it(`${mode}: readable ink, a visible accent, Material names`, () => {
      for (const pal of palettes) for (let seed = 0; seed < 6; seed++) {
        const c = P.materialSet(P.hydrate(pal), mode, seed);
        expect(P.contrast(P.hexToRgb(c.ink), P.hexToRgb(c.paper))).toBeGreaterThanOrEqual(4.5);
        expect(P.contrast(P.hexToRgb(c.accent), P.hexToRgb(c.paper))).toBeGreaterThanOrEqual(3);
        expect(c.names).toHaveLength(3);
      }
    });
  }
  it("modern paper stays neutral (no yellowish paper)", () => {
    const c = P.materialSet(P.hydrate(palettes[3]), "modern", 0);
    expect(["#eeeeee", "#f5f5f5", "#ffffff"]).toContain(c.paper);
  });
});

describe("curation document", () => {
  it("keeps the new covers, their colour seed and grid placed scenes", () => {
    const doc = curationDocumentSchema.parse({ title: "T", coverPage: { style: "collage", seed: 3 },
      items: [{ id: "w_1", scenes: [{ src: "https://example.com/a.jpg", grid: { c: 6, r: 4, x: 7 } }] }] });
    expect(doc.coverPage?.style).toBe("collage");
    expect(doc.coverPage?.seed).toBe(3);
    expect(doc.items[0].scenes[0].grid).toEqual({ c: 6, r: 4, x: 7 });
    expect(() => curationDocumentSchema.parse({ items: [{ id: "w_1", scenes: [{ src: "https://example.com/a.jpg", grid: { c: 13, r: 4 } }] }] })).toThrow();
  });
});
