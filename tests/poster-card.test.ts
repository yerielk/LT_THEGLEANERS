import { describe, expect, it } from "vitest";
import { cardSchema, curationDocumentSchema, pageSchema } from "../src/lib/curation/document";

describe("poster card and page settings", () => {
  it("accepts the card options the editor writes", () => {
    const card = cardSchema.parse({ style: "rebus", tone: "bold", hue: 2, ratio: "portrait", align: "center",
      objects: [{ kind: "star", at: 1, size: 0.8 }, { src: "/api/curation-assets/abc_123", at: 0 }] });
    expect(card.objects?.[1].size).toBe(1);
  });
  it("refuses an object that is both drawn and uploaded, or neither", () => {
    expect(cardSchema.safeParse({ objects: [{ kind: "sun", src: "https://example.com/a.png", at: 0 }] }).success).toBe(false);
    expect(cardSchema.safeParse({ objects: [{ at: 0 }] }).success).toBe(false);
  });
  it("refuses data URLs for uploaded objects", () => {
    expect(cardSchema.safeParse({ objects: [{ src: "data:image/png;base64,AAAA", at: 0 }] }).success).toBe(false);
  });
  it("defaults card and page to null on a document", () => {
    const d = curationDocumentSchema.parse({ items: [] });
    expect(d.card).toBeNull();
    expect(d.page).toBeNull();
    expect(pageSchema.parse({ tone: "card", face: "serif" })).toEqual({ tone: "card", face: "serif" });
  });
});
