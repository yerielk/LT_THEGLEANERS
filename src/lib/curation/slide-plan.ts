/**
 * Which pictures "이미지로 공유" makes from a curation, shared by the export dialog (to show and count them) and
 * the slide route (to draw one). Pure, so the browser can import it.
 */
export const SLIDE_RATIOS = {
  "4x5": { width: 1080, height: 1350 },
  "1x1": { width: 1080, height: 1080 },
  "9x16": { width: 1080, height: 1920 },
  blog: { width: 1200, height: 630 },
} as const;
export type SlideRatio = keyof typeof SLIDE_RATIOS;
export const SLIDE_COMPOSE = ["cover", "works", "list"] as const;
export type SlideCompose = (typeof SLIDE_COMPOSE)[number];
export const SLIDE_LAYOUTS = ["plate", "note", "list"] as const;
export type SlideLayout = (typeof SLIDE_LAYOUTS)[number];
export type SlideTheme = "light" | "dark";

export interface SlideOptions { ratio: SlideRatio; compose: SlideCompose; layout: SlideLayout; theme: SlideTheme; link: boolean; notes: boolean }
export type Slide = { kind: "cover" } | { kind: "work"; index: number } | { kind: "index" } | { kind: "end" };

/** An Instagram carousel holds at most 20 pictures. */
export const MAX_SLIDES = 20;
export const DEFAULT_SLIDE_OPTIONS: SlideOptions = { ratio: "4x5", compose: "works", layout: "plate", theme: "light", link: true, notes: true };

const pick = <T extends string>(value: string | null, allowed: readonly T[], fallback: T): T => (allowed as readonly string[]).includes(value ?? "") ? (value as T) : fallback;

export function parseSlideOptions(q: URLSearchParams): SlideOptions {
  const d = DEFAULT_SLIDE_OPTIONS;
  return {
    ratio: pick(q.get("ratio"), Object.keys(SLIDE_RATIOS) as SlideRatio[], d.ratio),
    compose: pick(q.get("compose"), SLIDE_COMPOSE, d.compose),
    layout: pick(q.get("layout"), SLIDE_LAYOUTS, d.layout),
    theme: pick(q.get("theme"), ["light", "dark"] as const, d.theme),
    link: q.get("link") !== "0",
    notes: q.get("notes") !== "0",
  };
}

export function slideQuery(o: SlideOptions): string {
  return new URLSearchParams({ ratio: o.ratio, compose: o.compose, layout: o.layout, theme: o.theme, link: o.link ? "1" : "0", notes: o.notes ? "1" : "0" }).toString();
}

/** canLink: the curation opens for other people, so a closing picture with its address makes sense. */
export function slidePlan(works: number, o: SlideOptions, canLink: boolean): Slide[] {
  const end: Slide[] = o.link && canLink ? [{ kind: "end" }] : [];
  if (o.compose === "cover") return [{ kind: "cover" }];
  // the works as one list, whether picked as the whole set or as the shape of the work pages
  if (o.compose === "list" || o.layout === "list" || works === 0) return [{ kind: "cover" }, ...(works ? [{ kind: "index" } as Slide] : []), ...end];
  const room = MAX_SLIDES - 1 - end.length;
  return [{ kind: "cover" }, ...Array.from({ length: Math.min(works, room) }, (_, index): Slide => ({ kind: "work", index })), ...end];
}
