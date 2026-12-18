import { describe, it, expect } from "vitest";
import { and, isNotNull, isNull } from "drizzle-orm";
import { freshDb } from "./helpers";
import { extractPalettes } from "../src/lib/services/palettes";
import { works } from "../src/lib/schema";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-13T00:00:00.000Z");
const PALETTE = [{ hex: "#112233", weight: 1 }];

describe("cover colour backfill", () => {
  it("does not retry a cover it could not read until a month has passed", async () => {
    const db = await freshDb();
    const waiting = await db.select({ id: works.id, url: works.artworkUrl }).from(works).where(and(isNotNull(works.artworkUrl), isNull(works.palette)));
    expect(waiting.length).toBeGreaterThan(2);
    const unreadable = new Set(waiting.slice(0, 2).map((w) => w.url));
    const tried: string[] = [];
    const sample = async (url: string) => { tried.push(url); return unreadable.has(url) ? null : PALETTE; };

    const first = await extractPalettes(1000, { db, sample, now: NOW, pauseMs: 0 });
    expect(first).toEqual({ checked: waiting.length, sampled: waiting.length - 2, failed: 2 });

    tried.length = 0;
    expect(await extractPalettes(1000, { db, sample, now: new Date(NOW.getTime() + 29 * DAY), pauseMs: 0 })).toEqual({ checked: 0, sampled: 0, failed: 0 });
    expect(tried).toEqual([]);

    const later = await extractPalettes(1000, { db, sample, now: new Date(NOW.getTime() + 31 * DAY), pauseMs: 0 });
    expect(later).toEqual({ checked: 2, sampled: 0, failed: 2 });
    expect(new Set(tried)).toEqual(unreadable);
  }, 30_000); // writes a palette for every seeded cover; CI takes 4-5s, right at vitest's 5s default
});
