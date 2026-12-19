# Curation templates and v5 service integration

The approved THE SPREAD, THE EDIT and AFTERIMAGE renderers and v5 editor live under `public/curation/`. The live app embeds these files rather than recreating their typography, palette rules or layout planner in React.

## User flow

- My rooms → Create a curation, or choose works in Browse works and open Curate.
- Write, Design, Preview and Focus use the approved v5 UI. Add a work searches the real internal catalog and external providers, not sample data. Work identity comes from the catalog; descriptions, reasons and layouts belong to the curation.
- Autosave and Save write a private account-owned draft to PostgreSQL. The address changes to its edit URL once created. View opens the persisted template; My rooms lists it. Existing and MCP-created drafts can be edited here too. Existing gallery views remain unchanged until saved through the new editor.
- Each curation keeps one document across all three templates: subtitle, curator, introduction, ordered catalog IDs, separate reason/body, scenes/captions/aspect ratios, layout, featured flag, palette and accent choice.
- Conflicting saves from another tab stop autosave and retain the current text in memory. Download JSON before reloading. A network failure shows an error and Save retries; unsaved changes trigger a browser leave warning. Service mode never reads/writes the prototype's shared localStorage draft.

## Persistence and APIs

Run `npm run db:setup` before starting the updated app. Migration `0002_curation_editor` adds `exhibitions.curation_data` and `curation_assets`. The existing deployment script already runs this command. The Docker web image now copies `public/` so the editor/templates are available in standalone deployments.

| Endpoint | Purpose |
| --- | --- |
| `POST /api/curations` | Create an idempotent private draft, including empty drafts |
| `GET /api/curations/:id` | Read the normalized document/version under existing exhibition permissions |
| `PATCH /api/curations/:id` | Owner-only, version-checked document save; synchronizes exhibition items and CURATED taste signals |
| `POST /api/curations/:id/assets` | Owner-only raw image upload (8 MB maximum) |
| `GET /api/curation-assets/:id` | Serve an image under its parent curation's read permissions, without public caching |

Images are decoded and re-encoded to WebP with a maximum 1800px side and stored in PostgreSQL, so they survive redeployment without a separate storage account or disk mount. Uploads are limited to 200 per curation. SVG/executable uploads are refused; metadata is stripped by re-encoding. The approved palette engine's median-cut implementation is reused on a 72px server sample for uploads. Existing remote cover palettes are computed by the template when CORS permits (otherwise its deterministic fallback), then persisted with the document. No server fetches arbitrary remote image URLs.

The document allows 64 works, 12 scenes per work, 50,000 characters per body/introduction and a 1 MB total JSON request. Drafts remain private; this integration does not add a publishing/social workflow. Upload removal detaches a scene from the document; stored assets remain until the curation is deleted. A storage garbage-collection policy can be added if usage warrants it.

Template `postMessage` calls now require the same origin and the expected parent/opener. A ready handshake retries until React hydrates and provides the document. These are integration changes; template rendering, parser behavior, layout rhythm, palette guardrails and fonts are preserved. THE SPREAD's featured switch remains visually ineffective, as in v4; the editor explains this.

## Verification

- `npm run typecheck`
- `npm test -- --maxWorkers=1`
- `npm run build -- --webpack` (also checked with `NEXT_OUTPUT=standalone`)
- `LECTA_E2E_URL=http://localhost:3041 npm run test:curation-e2e` against a local/demo test server with a disposable database (requires the optional Playwright package and Chromium). Covers real catalog search, long writing, keyboard reorder, scene upload, three-template switching, server reload, the reader, My rooms and 390px layout. External search is stubbed for a deterministic browser test; the editor uses the real provider API in normal use.

`LECTA_DIST_DIR` can select an isolated Next.js output directory when a developer server is already running. Verification uses a separate temporary Postgres container and never a deployment database.

## 2026-11-16 feedback round

- Writing is edited as it reads: the note field is a rich field (bold, italic, quote shown as themselves) that still stores the `**bold**`, `*italic*`, `> quote` subset the templates parse.
- Save stores the draft and then opens the finished curation. Returning with Edit curation restores the page and mode that were open (session storage, per curation).
- A layout picked by the author is always applied. Missing scenes fall back to the cover, a quote page without a marked quote uses the opening sentence, and a quote page keeps the rest of the writing below the quote.
- Covers load with CORS first (needed for colour sampling) and fall back to a plain load, so hosts without CORS headers still show their image. `curationView` falls back to the catalog artwork when a stored item has no cover.
- The selection tray is mounted in the root layout and follows the visitor on every page except the editor and onboarding.

## 2026-11-30 one template system

The three templates and the editor now share one set of files instead of four inlined copies.

| File | What it holds |
| --- | --- |
| `public/curation/shared/tokens.css` | Template-side design tokens (DESIGN.md 2.2): colours, `--font-curation-*`, radius, the three shadows, motion. Loaded first by every template and the editor |
| `public/curation/shared/curation.css` | Covers, scroll reveal, the cover pages (Type, Index, Photo index, Photo) and the editor's note. Loaded right after each template's own `<style>`, the cascade position the runtime-injected styles had |
| `public/curation/shared/lecta-palette.js`, `lecta-core.js`, `lecta-samples.js` | Palette engine, template core (including the type roles and faces, `L.FACES`, `L.ROLES`) and prototype samples, previously copied byte for byte into each template |

Each template keeps only its own layout CSS and renderer, and maps its short names (`--serif`, `--sans`, `--kr`, `--brand`, `--ease`, `--mute`, `--faint`, `--sh`) onto tokens. Visible changes are small: captions and meta use the design-system greys (warm `--color-grey`) instead of the old cool greys, covers hang with `--shadow-hang`, and the reveal uses `--duration-reveal`, and the shared easing is `--ease-out` (same curve). `--faint` maps to `--color-grey` rather than `--color-grey-faint`, because the template uses it for readable text (bylines, numbers) and `--color-grey-faint` is below 4.5:1 on white.

Asset URLs carry `?v=` so a deploy is not served stale shared files. Bump it when a shared file changes.

## 2026-12-11 typographic covers, grid photos, tags

| What | Where |
| --- | --- |
| **Typeset** (modern) and **Collage** (louder) covers. The page is filled both ways: each title line runs edge to edge (`[data-hfit]`), the works' titles cross between them in smaller cells of a 12-column row, a rail runs down the side (`[data-vfit]`), and the titles that do not fit take the remaining height. When the stack is too tall every line steps down together and is then widened back to the edge (width axis where the face has one, otherwise tracking). Typeset is the default cover when nothing is set; an uploaded photo goes into the first row (typeset) or beside the first line (collage). Neither shows the works' covers: no inline thumbnails, no floating cover on hover. | `L.typeSheet`, `L.fitSheet`, `L.fitLines` in `lecta-core.js`; `.lc-sheet` in `curation.css` |
| **Material colour sets.** Three flat colours (paper, ink, accent) from the Material Design palette, in the spirit of threebu.it's random material palette, but dealt from the works: the cover photo, hero and other works' palettes are snapped to their nearest Material swatches. Modern keeps neutral paper (Grey 100/200 or white) with ink from the leading hue; Collage uses the leading hue as a field. Ink is at least 4.5:1, the accent at least 3:1. "다른 색 조합" in the editor bumps `coverPage.seed`, which changes the leading hue and shade within the same family. The template reports the chosen set back to the editor (`lecta:state.coverColors`). | `materialSet` in `lecta-palette.js` |
| **Fonts from usemodify.com** (all SIL OFL, on Google Fonts): Syne, Young Serif, Cormorant, Playfair Display, EB Garamond, Montagu Slab, Jost, Barlow Condensed, Chivo, Space Mono, Sometype Mono. Hangul in Pretendard. Selectable per text role. | `L.FACES`, editor `FACES`, `TYPE_FACES` |
| **Grid photos.** A scene marked "그리드에 놓기" leaves the layout and goes onto a photo page right after the work, on the 12-column grid in square modules (`scene.grid = { c, r, x }`: columns wide, modules tall, start column or 0 for the next free place). The editor shows a small copy of the grid: drag a picture sideways to move it by whole columns, drag its corner to resize; buttons do the same for keyboards. The work's own page and its writing never move. Under 760px each picture is full width at its c:r ratio. | `L.photoGrid`, `.pg` in `curation.css`; `photoGridSection` in the editor |

### Tags

The vocabulary grew from 41 to 103 tags. Two new categories (migration `0008_tag_categories` adds them to the `tag_category` enum): **SETTING** (도시, 바다, 밤, 여름, 겨울, 비 오는 날, 여행과 길 위, 학교, 우주 ...) and **FORM** (로드무비, 다큐멘터리, 실화, 에세이와 편지, 단편, 콘셉트 앨범, 연주곡, 비선형 서사, SF와 판타지, 애니메이션 ...). Existing categories gained themes (일과 노동, 계급, 전쟁, 예술과 창작, 퀴어, 음식, 자유 ...), moods (강렬한, 서늘한, 희망적인, 기묘한, 어두운, 벅찬 ...), looks (영상미, 흑백, 초현실적인, 로파이 ...), reasons (반전, 대사가 좋은, 가사가 좋은 ...) and pace (빠른 전개, 리듬감 있는 ...). Genre labels from TMDB and MusicBrainz map onto the new tags (`genre-tags.ts`). Browse works has a "태그로 둘러보기" panel grouped by `TAG_CATEGORIES`. Run `npm run tags:backfill` after deploying so existing works pick up the new inferred tags.

### Next (parked): decorating the cover

Stickers and objects on the cover are not built yet. The plan, for when it is picked up:

- A sticker layer over the cover page only, stored as `coverPage.stickers: [{ kind, src | glyph, x, y, w, rot, z }]` in percentages of the cover box so it survives every screen size.
- Sources: the works' own covers cut out as stickers, the author's uploads (PNG with transparency), and a small set of flat objects drawn for Lecta (arrows, stamps, tape, numbers, hand-drawn marks like the rebus references). No emoji packs, no gradients.
- Placement snaps to the same 12-column grid by default (hold a key to place freely), so stickers sit with the type rather than over it at random.
- Editing happens in Preview on the cover itself: drag, corner to scale, a rotate handle, delete. A canvas library is not needed for this; plain pointer events on absolutely positioned elements, as the grid photo editor does, are enough.

## Poster cards, editorial covers and page options (December 2026)

- **Card** (Design > Cover > Card): what a curation shows on the home page, the curations tab and search. Drawn by
  `public/curation/shared/lecta-card.js` on a 640 board and scaled to its box. Styles: list (title and works fill the
  board across and down, every phrase measured into its slot; layout a or b; Montagu Slab, Herbiflora or Karrik),
  rebus (the title with objects between the words; lines fill the width with equal margins or share one size,
  centred; objects are picked, moved to a word, resized, or uploaded by the curator), specimen (overlapping display
  type with the works as labels; Avara, Instrument Serif or Montagu Slab) and photo (the uploaded cover photo).
  Three strengths (calm, mid, bold) with four hue sets each, square or 3:4. The curator and Lecta never appear on a
  card. Stored as `card` on the curation document; with none set the style and colours follow the curation number.
- **Editorial and Specimen covers** (inside the curation): white space on the grid, the curator, the number and Lecta
  named only here. Editorial pairs its Latin face with the Hangul: Karrik, Syne, DINish or Archivo beside Pretendard
  gothic, or Montagu Slab and Instrument Serif beside Gowun Batang when the curator picks serif (`coverPage.en`).
- **Pages**: the inside pages' paper (the works' colours, white, or the card's colours) and a face pairing
  (template, gothic with Karrik, serif with serif). Roles set under Typography still win. Stored as `page`.
- Fonts: all from the usemodify.com list (SIL OFL). Avara, Karrik, Bagnard, Herbiflora and DINish are self-hosted in
  `public/fonts`; the rest load from Google Fonts.

## 2026-12-19 cropping the cover photo, title colour

- The uploaded photo fills the cover page edge to edge in Photo, My cover, Contents and Photo Index. My cover no longer sits whole on grey paper; it still carries no type, and its hint links to the Photo cover for a title over the photo.
- **사진 자르기** opens a crop view over the preview: black around, a frame in the preview's shape (desktop or mobile), the photo outside it dimmed. Drag to move, wheel, pinch, the slider or +/− to zoom, arrows and +/− on the keyboard. The photo never gets smaller than the frame. Stored as `coverPage.crop = { x, y, z }`: the point kept in view (CSS `object-position` %) and a zoom from that point (1 to 4), applied by `L.cropStyle` through `--cx`, `--cy`, `--cz`. The card outside keeps the same point (`object-position`), not the zoom, because its shape differs.
- **제목 색** on the Photo cover: white (default), black or any colour code, stored as `coverPage.ink`. A dark colour lightens the photo slightly instead of darkening it (`.lc-inkdark`). The card outside uses the same colour.
