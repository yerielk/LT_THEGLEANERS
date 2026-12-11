/**
 * What a curation card shows, read from the curation's own cover setting so the card matches the cover readers see:
 * the uploaded photo for the photo covers, otherwise the typographic cover. Safe to import from client components.
 */
export interface CardCover {
  style: "type" | "photo";
  image: string | null;
}

export type CoverLike = { style?: string | null; image?: { src?: string | null } | null } | null | undefined;

export function cardCover(cover: CoverLike): CardCover {
  const src = cover?.image?.src || null;
  const photo = !!src && cover?.style !== "type" && cover?.style !== "index";
  return photo ? { style: "photo", image: src } : { style: "type", image: null };
}
