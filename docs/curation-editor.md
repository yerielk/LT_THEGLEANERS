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
| `public/curation/shared/tokens.css` | Template-side design tokens (DESIGN.md 2.2): colours, `--font-curation-*`, author font options, radius, the three shadows, motion. Loaded first by every template and the editor |
| `public/curation/shared/curation.css` | Covers, scroll reveal, typography presets and the cover page (Poster, Field, Vertical, Photo). Loaded right after each template's own `<style>`, the cascade position the runtime-injected styles had |
| `public/curation/shared/lecta-type.js` | The single font option table (title, body, sizes). The editor's picker and the templates read the same list; stacks point at the tokens |
| `public/curation/shared/lecta-palette.js`, `lecta-core.js`, `lecta-samples.js` | Palette engine, template core and prototype samples, previously copied byte for byte into each template |

Each template keeps only its own layout CSS and renderer, and maps its short names (`--serif`, `--sans`, `--kr`, `--brand`, `--ease`, `--mute`, `--faint`, `--sh`) onto tokens. Visible changes are small: captions and meta use the design-system greys (warm `--color-grey`) instead of the old cool greys, covers hang with `--shadow-hang`, and the reveal uses `--duration-reveal`. `--faint` maps to `--color-grey` rather than `--color-grey-faint`, because the template uses it for readable text (bylines, numbers) and `--color-grey-faint` is below 4.5:1 on white.

Asset URLs carry `?v=` so a deploy is not served stale shared files. Bump it when a shared file changes.

My rooms has a Delete action per curation. The first press asks inline (no browser dialog), the second calls `DELETE /api/curations/:id`, which is owner-only and removes the curation with its works, uploaded images, curation taste signals, likes and shelf entries.
