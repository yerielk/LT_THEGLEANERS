/**
 * What a curation card shows where curations are gathered (home, search, my page) and in the link preview.
 * With an uploaded photo: the photo (with the title, or alone when the author asked for that), or the author's own
 * finished cover (custom). Without one the card is always the search or the swatch cover, whatever the cover page
 * inside is: the cover page's own search or swatch when it is one, otherwise the author's pick for outside (outer),
 * otherwise one of the two by the curation's number so neighbouring cards differ. White or dark (mode) and the colour
 * (color, unset: recommended from the works) are shared with the cover page. When the author picked none of shape,
 * mode or colour, all three take turns by number (defaultTemplate, defaultMode, cardColour), so a list mixes them. Safe to import from client components.
 */
export interface CardCover {
  style: "photo" | "custom" | "search" | "swatch";
  image: string | null;
  /** search and swatch only */
  mode?: "light" | "dark";
  /** search and swatch only: the author's colour code, or null to recommend one from the works */
  color?: string | null;
  /** search and swatch only: nothing picked for outside, so shape, mode and colour all vary by number */
  auto?: boolean;
  /** photo only: the point of the photo the author kept in view on the cover page, as CSS object-position */
  focus?: string;
  /** photo only: the title colour the author picked for over the photo */
  ink?: string;
}

export type CoverLike = {
  style?: string | null; plain?: boolean | null; mode?: string | null; color?: string | null; outer?: string | null;
  image?: { src?: string | null } | null;
  crop?: { x?: number; y?: number } | null; ink?: string | null;
} | null | undefined;

export const defaultTemplate = (number: number): "search" | "swatch" => (Math.abs(number | 0) % 2 ? "search" : "swatch");
/** With no mode picked, white or dark by the next bit of the number, so the four shape and mode pairs take turns. */
export const defaultMode = (number: number): "light" | "dark" => (Math.floor(Math.abs(number | 0) / 2) % 2 ? "dark" : "light");

/**
 * The colour of a search or swatch card: the author's code, else one of the colours recommended from the works,
 * the first when the author picked the shape, taken in turn by number when nothing was picked so neighbours differ.
 * Keep in step with outerColour in curation-editor-v5.html.
 */
export function cardColour(face: CardCover, recommended: { hex: string }[], number = 0): string {
  if (face.color) return face.color;
  if (!recommended.length) return "#455A64";
  return recommended[face.auto ? Math.abs(number | 0) % recommended.length : 0].hex;
}

/** Cover page styles that are type only: an uploaded photo is kept for later but never shown on their card. */
const TYPE_ONLY = new Set(["type", "index", "search", "swatch"]);
const isTemplate = (v: unknown): v is "search" | "swatch" => v === "search" || v === "swatch";

export function cardCover(cover: CoverLike, number = 0): CardCover {
  const style = cover?.style ?? null;
  const src = cover?.image?.src || null;
  if (src && style === "custom") return { style: "custom", image: src };
  if (src && !TYPE_ONLY.has(style ?? "")) {
    // the author asked for the photo alone outside: shown like a finished cover, nothing over it
    if (cover?.plain) return { style: "custom", image: src };
    const face: CardCover = { style: "photo", image: src };
    const c = cover?.crop, pct = (v: unknown) => (typeof v === "number" && v >= 0 && v <= 100 ? v : 50);
    if (c) face.focus = `${pct(c.x)}% ${pct(c.y)}%`;
    if (typeof cover?.ink === "string" && /^#[0-9a-fA-F]{6}$/.test(cover.ink)) face.ink = cover.ink;
    return face;
  }
  const color = typeof cover?.color === "string" && /^#[0-9a-fA-F]{6}$/.test(cover.color) ? cover.color : null;
  const auto = !isTemplate(style) && !isTemplate(cover?.outer);
  const kind = isTemplate(style) ? style : isTemplate(cover?.outer) ? cover.outer : defaultTemplate(number);
  const mode = cover?.mode === "dark" || cover?.mode === "light" ? cover.mode : auto ? defaultMode(number) : "light";
  return { style: kind, image: null, mode, color, auto };
}
