import { z } from "zod";

export const TEMPLATES = ["the-spread", "the-edit", "afterimage", "the-folio"] as const;
export const paletteSchema = z.array(z.object({ hex: z.string().regex(/^#[0-9a-f]{6}$/i), weight: z.number().min(0).max(1) })).max(6);
// Never persist executable/data URLs from the prototype. Uploads get an authenticated asset URL.
const imageUrl = z.string().max(2048).refine((s) => /^\/api\/curation-assets\/[a-zA-Z0-9_-]+$/.test(s) || /^\/curation\/scenes\/[a-zA-Z0-9_-]+\.(?:webp|jpe?g|png)$/.test(s) || /^https:\/\//i.test(s), "Use an uploaded image or HTTPS image URL");
const image = z.object({ src: imageUrl });
const text = (max: number) => z.string().max(max).default("");
export const curationItemSchema = z.object({
  id: z.string().min(3).max(64).regex(/^[A-Za-z0-9_-]+$/),
  title: text(200), creator: text(300), year: text(20), medium: text(30),
  reason: text(400), note: text(50000),
  layout: z.enum(["", "auto", "page", "inset", "full", "plate", "quote"]).default(""),
  featured: z.boolean().default(false),
  /** The Spread: columns the picture spans (2 to 9); 0 lets the layout decide. */
  size: z.number().int().min(0).max(9).optional(),
  cover: image.nullable().default(null),
  scenes: z.array(image.extend({
    caption: text(120), ar: z.number().positive().max(100).nullable().optional(),
    /** A photo set between paragraphs: true crops it to the column's 4:3 frame; otherwise it keeps its shape. */
    crop: z.boolean().optional(),
    /** Placed on the photo page's 12-column grid: c columns wide, r square modules tall, starting at column x (0 = next free). */
    grid: z.object({ c: z.number().int().min(2).max(12), r: z.number().int().min(1).max(12), x: z.number().int().min(0).max(12).default(0) }).nullable().optional(),
  })).max(12).default([]),
  palette: paletteSchema.nullable().default(null),
});
export const COVER_STYLES = ["template", "editorial", "specimen", "typeset", "collage", "type", "contents", "index", "photoindex", "photo", "custom", "search", "swatch", "poster", "field", "vertical"] as const;
/**
 * The curation's own cover page. With no setting the cover is the typeset cover, or the uploaded photo when there is one.
 * typeset (modern) and collage (louder) fill the page with type in three Material colours and can hold the uploaded photo too.
 * contents sets the title beside a table of contents, with the hovered work's cover between, or the uploaded photo behind.
 * custom is a finished cover the author made elsewhere (Canva, Figma, a scan): the uploaded image is shown as it is,
 * with no title or labels laid over it, on the cover page, the curation card and the link preview.
 * search sets the title as if typed into a search field, a caret blinking in the cover colour; swatch is a colour
 * reference card, a chip of the cover colour above a band with its code and the title. Both come in white or dark (mode),
 * in a colour recommended from the works unless the author typed a code (color). Without a photo, the card outside is
 * always one of these two, whatever the cover page is (see card-cover.ts).
 * "template" keeps the template's opening with no extra page. poster/field/vertical are older styles, shown as type or photo.
 */
export const coverPageSchema = z.object({
  style: z.enum(COVER_STYLES).default("template"),
  /** Which Material colour set the typeset and collage covers deal from the works' colours ("다른 색 조합"). */
  seed: z.number().int().min(0).max(9999).optional(),
  /** The editorial cover's Latin face: karrik, syne, din or archivo beside Pretendard gothic, or serif (Montagu Slab, Instrument Serif, Gowun Batang). */
  en: z.enum(["karrik", "syne", "din", "archivo", "serif"]).optional(),
  image: image.nullable().default(null),
  /** With an uploaded photo: the card and link preview outside show the photo alone, no title or labels over it. The cover page inside keeps its title. */
  plain: z.boolean().optional(),
  /** search and swatch: white (default) or dark. */
  mode: z.enum(["light", "dark"]).optional(),
  /** search and swatch: the cover colour as #RRGGBB. Unset, the first colour recommended from the works. */
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  /** The card outside (home, search, link preview) when there is no photo: always search or swatch. Unset, the cover
   *  page's own when it is one of the two, otherwise one picked by the curation's number. */
  outer: z.enum(["search", "swatch"]).optional(),
  /** How the uploaded photo sits in the cover (photo, custom, contents, photoindex): the point of the photo kept in view
   *  as percentages (x, y, CSS object-position) and a zoom (z, 1 = the photo just fills the page). Set in the editor's crop view. */
  crop: z.object({ x: z.number().min(0).max(100), y: z.number().min(0).max(100), z: z.number().min(1).max(4) }).optional(),
  /** photo: the colour of the title and labels over the photo as #RRGGBB. Unset, white. */
  ink: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  palette: paletteSchema.nullable().default(null),
});
/**
 * The poster card a curation shows where curations are gathered (home, the curations tab). Drawn by
 * public/curation/shared/lecta-card.js; every field is optional and falls back to a default picked from the number.
 * list fills the board with the title and works in rows and columns, rebus sets the title with objects between the words,
 * specimen overlaps display type with the works as labels, photo shows the uploaded cover photo.
 */
export const CARD_STYLES = ["list", "rebus", "specimen", "photo"] as const;
export const CARD_FACES = ["montagu", "herbiflora", "karrik", "avara", "instrument"] as const;
/** Keep in step with LectaCard.OBJECTS. */
export const CARD_OBJECTS = ["sun", "moon", "star", "eye", "hand", "note", "book", "film", "tv", "plane", "flake", "heart", "wave", "flower", "key", "house"] as const;
export const cardSchema = z.object({
  style: z.enum(CARD_STYLES).optional(),
  tone: z.enum(["calm", "mid", "bold"]).optional(),
  hue: z.number().int().min(0).max(3).optional(),
  ratio: z.enum(["square", "portrait"]).optional(),
  layout: z.enum(["a", "b"]).optional(),
  align: z.enum(["fill", "center"]).optional(),
  face: z.enum(CARD_FACES).optional(),
  /** Objects in the rebus title: after word `at`, at `size` times the default; a drawn kind or an uploaded picture. */
  objects: z.array(z.object({ kind: z.enum(CARD_OBJECTS).optional(), src: imageUrl.optional(), at: z.number().int().min(0).max(40), size: z.number().min(0.3).max(2).default(1) })
    .refine((o) => !!o.kind !== !!o.src, "An object is either a drawn kind or an uploaded picture")).max(8).optional(),
});
export type CurationCard = z.infer<typeof cardSchema>;
/** The inside pages: paper from the works' colours, plain white or the card's colours; faces paired gothic or serif. */
export const pageSchema = z.object({ tone: z.enum(["works", "white", "card"]).optional(), face: z.enum(["template", "gothic", "serif"]).optional() });
export const TITLE_FONTS = ["template", "editorial", "grotesk", "black", "mono"] as const;
export const BODY_FONTS = ["template", "sans", "myeongjo"] as const;
const SIZES = ["sm", "md", "lg"] as const;
/** Faces the templates can load (all SIL Open Font License); each pairs a Latin and a Hangul font. Keep in step with L.FACES. */
export const TYPE_FACES = ["bodoni", "instrument", "karrik", "montagukr", "avara", "herbiflora", "dinish", "nanook", "panamera", "rumeur", "banquise", "aquis", "xxqueen", "ancial", "glacier", "fraunces", "dmserif", "anton", "archivo", "black", "grotesk", "mono", "puddles", "syne", "youngserif", "cormorant", "playfair", "ebgaramond", "montagu", "jost", "barlow", "chivo", "spacemono", "sometype", "pretendard", "myeongjo", "gowun", "notoserif", "notosans", "gothica1", "plexkr", "nanumgothic", "gowundodum", "dohyeon", "blackhan", "jua", "orbit", "bagel", "gasoek", "hahmlet", "songmyung", "diphylleia", "nanumpen"] as const;
/** Text roles the author can style one by one. Keep in step with L.ROLES. */
export const TYPE_ROLES = ["coverTitle", "coverSub", "note", "heading", "body", "quote", "label"] as const;
export const roleStyleSchema = z.object({
  font: z.enum(TYPE_FACES).optional(),
  size: z.enum(["xs", "sm", "md", "lg", "xl"]).optional(),
  weight: z.enum(["light", "regular", "bold", "black"]).optional(),
  tracking: z.enum(["tight", "normal", "wide", "wider"]).optional(),
  case: z.enum(["none", "upper"]).optional(),
  align: z.enum(["left", "center", "right"]).optional(),
  italic: z.boolean().optional(),
});
const rolesSchema = z.object(Object.fromEntries(TYPE_ROLES.map((r) => [r, roleStyleSchema.optional()])) as Record<(typeof TYPE_ROLES)[number], z.ZodOptional<typeof roleStyleSchema>>);
/**
 * Typography, applied the same way in every template. title/body/titleSize/bodySize are the older presets and
 * act as defaults; roles style each text role on its own and win over them.
 */
export const typographySchema = z.object({
  title: z.enum(TITLE_FONTS).default("template"),
  body: z.enum(BODY_FONTS).default("template"),
  titleSize: z.enum(SIZES).default("md"),
  bodySize: z.enum(SIZES).default("md"),
  roles: rolesSchema.default({}),
});
export const curationDocumentSchema = z.object({
  title: z.string().trim().max(120).default(""), subtitle: text(160), curator: text(60), intro: text(50000),
  template: z.enum(TEMPLATES).default("the-spread"),
  accentIndex: z.number().int().min(0).max(100).nullable().default(null),
  heroId: z.string().max(64).optional(),
  coverPage: coverPageSchema.nullable().default(null),
  card: cardSchema.nullable().default(null),
  page: pageSchema.nullable().default(null),
  typography: typographySchema.nullable().default(null),
  items: z.array(curationItemSchema).max(64).refine((items) => new Set(items.map((i) => i.id)).size === items.length, "A work can appear only once"),
});
export type CurationDocument = z.infer<typeof curationDocumentSchema>;
export type CurationItem = CurationDocument["items"][number];
