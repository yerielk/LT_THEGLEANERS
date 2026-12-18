/**
 * What a curation card shows, read from the curation's own cover setting so the card matches the cover readers see:
 * the author's finished cover image as it is (custom), the uploaded photo for the photo covers, otherwise the
 * typographic cover. Safe to import from client components.
 */
export interface CardCover {
  style: "type" | "photo" | "custom";
  image: string | null;
}

export type CoverLike = { style?: string | null; plain?: boolean | null; image?: { src?: string | null } | null } | null | undefined;

export function cardCover(cover: CoverLike): CardCover {
  const src = cover?.image?.src || null;
  if (src && cover?.style === "custom") return { style: "custom", image: src };
  // the author asked for the photo alone outside: shown like a finished cover, nothing over it
  if (src && cover?.plain && cover.style !== "type" && cover.style !== "index") return { style: "custom", image: src };
  const photo = !!src && cover?.style !== "type" && cover?.style !== "index";
  return photo ? { style: "photo", image: src } : { style: "type", image: null };
}
