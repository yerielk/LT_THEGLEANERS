import { describe, expect, it } from "vitest";
import { cardCover } from "../src/lib/curation/card-cover";
import { coverPageSchema } from "../src/lib/curation/document";

describe("custom cover (the author's own finished cover image)", () => {
  const src = "/api/curation-assets/abc_123";

  it("is a stored cover style", () => {
    expect(coverPageSchema.parse({ style: "custom", image: { src } }).style).toBe("custom");
  });

  it("puts the uploaded image on the card as it is", () => {
    expect(cardCover({ style: "custom", image: { src } })).toEqual({ style: "custom", image: src });
  });

  it("falls back to the typographic card until an image is uploaded", () => {
    expect(cardCover({ style: "custom", image: null })).toMatchObject({ style: "swatch", image: null });
  });

  it("leaves the photo cover unchanged", () => {
    expect(cardCover({ style: "photo", image: { src } })).toEqual({ style: "photo", image: src });
  });
});

describe("photo shown alone on the card (plain)", () => {
  const src = "/api/curation-assets/abc_123";
  it("shows the photo with no title when the author asks for it", () => {
    expect(cardCover({ style: "photo", plain: true, image: { src } })).toEqual({ style: "custom", image: src });
  });
  it("keeps the typographic card when there is no photo", () => {
    expect(cardCover({ style: "photo", plain: true, image: null })).toMatchObject({ style: "swatch", image: null });
  });
  it("is stored on the cover setting", () => {
    expect(coverPageSchema.parse({ style: "photo", plain: true, image: { src } }).plain).toBe(true);
  });
});

describe("cropped photo cover and its title colour", () => {
  const src = "/api/curation-assets/abc_123";
  it("keeps the crop and title colour the author set", () => {
    const cp = coverPageSchema.parse({ style: "photo", image: { src }, crop: { x: 30, y: 72.5, z: 1.8 }, ink: "#FFD54F" });
    expect(cp.crop).toEqual({ x: 30, y: 72.5, z: 1.8 });
    expect(cp.ink).toBe("#FFD54F");
  });
  it("never zooms out past filling the page and refuses bad colours", () => {
    expect(() => coverPageSchema.parse({ style: "photo", image: { src }, crop: { x: 50, y: 50, z: 0.8 } })).toThrow();
    expect(() => coverPageSchema.parse({ style: "photo", image: { src }, ink: "white" })).toThrow();
  });
  it("carries the kept point and the title colour to the card outside", () => {
    expect(cardCover({ style: "photo", image: { src }, crop: { x: 30, y: 72.5 }, ink: "#111111" })).toEqual({ style: "photo", image: src, focus: "30% 72.5%", ink: "#111111" });
  });
});
