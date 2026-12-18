import { describe, it, expect } from "vitest";
import { SEED_WORKS } from "../src/lib/data/catalog";
import { SEED_GENRES } from "../src/lib/data/seed-genres";
import { genreKeysOf } from "../src/lib/genres";

describe("seed genres", () => {
  it("has an entry for every seed work", () => {
    const missing = SEED_WORKS.filter((w) => !(w.id in SEED_GENRES)).map((w) => w.id);
    expect(missing).toEqual([]);
  });

  it("has no entry for an unknown work", () => {
    const ids = new Set(SEED_WORKS.map((w) => w.id));
    expect(Object.keys(SEED_GENRES).filter((id) => !ids.has(id))).toEqual([]);
  });

  it("gives each work 1-3 genres, each mapping to a known genre, without repeats", () => {
    for (const w of SEED_WORKS) {
      const labels = SEED_GENRES[w.id] ?? [];
      expect(labels.length, w.id).toBeGreaterThanOrEqual(1);
      expect(labels.length, w.id).toBeLessThanOrEqual(3);
      expect(new Set(labels).size, `${w.id} repeats a label`).toBe(labels.length);
      for (const label of labels) {
        expect(genreKeysOf(w.medium, [label]).length, `${w.id}: "${label}"`).toBeGreaterThanOrEqual(1);
      }
    }
  });
});
