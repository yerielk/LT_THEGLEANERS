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

- Covers, cards and work titles: Archivo (condensed, heavy). Hangul: Pretendard.
- Labels, numbers, metadata: IBM Plex Mono, small, uppercase for Latin.
- Long writing: the reader's chosen body face; justified with hyphenation in the curation templates.
- Faces are SIL Open Font License only.

## Words

- No em dashes (—) or en dashes (–) in anything people read: UI text, alt text, recommendation reasons, emails.
  Use a comma, a colon, parentheses or two sentences.
- No middots or bullets as separators; use a slash with spaces ( / ) or a line break.
- Korean copy is plain and friendly (해요체). English labels are short.

## Curation templates

- Edit the shared core in `public/curation/shared/` once; all three templates use it.
- Every work page clears the running head; full-bleed fields keep the edge and move only their contents.
