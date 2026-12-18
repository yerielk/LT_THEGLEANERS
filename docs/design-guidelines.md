# Lecta design guidelines

These rules apply to every change, by people and by AI agents. `npm run design:check` checks the mechanical ones on the
lines a pull request adds, and the "design check" workflow runs it on every pull request.

## Look

- Flat colour. No gradients, glows, grain or drop-shadow halos on new UI.
- No circles as decoration: no pill badges, no round colour dots, no `border-radius: 50%` or `99px` on chips and labels.
  Round controls that must be round (avatars, the floating request button) are the exception.
- Colours come from the works (cover palettes), not from a brand blue.
- Paper is neutral (#EDEDEB, white, near-black). No yellowish paper, no borders around items, no colour bars.
- Hover is the main motion: titles change width or weight, pictures lift a little or swap. Respect reduced motion.

## Type

Latin and Hangul are set differently on purpose. Latin keeps its faces; Hangul is always gothic.

- Latin display on the site: Instrument Serif (`--display`), italic where the design already uses it.
  Latin text: Instrument Sans (`--sans`). Cards and cover copy: Archivo condensed, labels in IBM Plex Mono.
- Latin display in the curation templates: Instrument Serif, Cormorant Garamond on dark pages; text in SUIT.
- Hangul everywhere falls through to Pretendard gothic. No myeongjo (Gowun Batang, MaruBuri, Noto Serif KR, Nanum
  Myeongjo) by default. `--kserif` and `--font-curation-kserif` are kept as names but resolve to Pretendard.
  The one opt-in: a curator who picks the serif pairing (editorial cover or Pages > serif) gets Gowun Batang with a
  serif Latin (Montagu Slab, Instrument Serif). It is never a default, and site chrome stays gothic.
- Covers are the one place Hangul gets a display face: the curation cover page sets Hangul display type in Hahmlet
  (a heavy serif, SIL OFL) behind each Latin face, because a heavy serif reads better than gothic at poster size and
  a decorative display face reads cheap. Typeset and Index stay gothic. Hangul on a cover is never letter-spaced or
  stretched to fill a line: the cover picks how many lines the title takes, tracking stays within -.02em and leading
  at 1 or more. No work covers on the cover page, no slashes between items, and the curator is a small "curated by".
- The search and swatch covers (cover styles `search`, `swatch`) set their Hangul title in Hahmlet
  (Google Fonts, SIL OFL) with Bagnard for Latin runs and DINish labels, on the cover page, the card and the link
  preview. The card outside a curation with no photo is always one of these two.
- Italic Latin lines must not fake an italic on Hangul: `font-synthesis-style: none` is set on the root.
- Myeongjo faces exist only as an author's own choice in the curation editor (L.FACES).
- Long writing in templates is justified with hyphenation.
- Faces are SIL Open Font License only.

## Grid and spacing

- One 12-column grid inside `.wrap` (max 1520px, `--edge` side margins, `--gutter` 24px, 16px under 860px).
  Lay out with `.grid12` or `repeat(var(--cols), minmax(0, 1fr))` and column spans. No ad-hoc `1fr 30em` pairs.
- Two-part headers: title on columns 1 to 7, the side text on 9 to 12. Card rows: 3 cards span 4 columns each,
  4 cards span 3 each.
- Spacing is an 8px scale: `--sp-1` 8, `--sp-2` 16, `--sp-3` 24, `--sp-4` 32, `--sp-6` 48, `--sp-8` 64, `--sp-12` 96.
  Sections are separated by `--section`. Avoid odd values like 14px, 22px or 28px.

## Words

- No em dashes (—) or en dashes (–) in anything people read: UI text, alt text, recommendation reasons, emails.
  Use a comma, a colon, parentheses or two sentences.
- No middots or bullets as separators; use a slash with spaces ( / ) or a line break.
- Korean copy is plain and friendly (해요체). English labels are short.

## Curation templates

- Edit the shared core in `public/curation/shared/` once; all three templates use it.
- Every work page clears the running head; full-bleed fields keep the edge and move only their contents.
