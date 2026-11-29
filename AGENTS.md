<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Design system (UI 작업 전 필수)

Before writing or changing any UI (CSS, JSX markup, class names, motion), read `DESIGN.md`.

- Use only the tokens in `src/styles/tokens.css` (`var(--color-*)`, `--font-*`, `--text-*`, `--radius-*`, `--shadow-*`, `--duration-*`, `--ease-*`). No raw hex colours, font stacks, shadows, radii, durations or cubic-beziers in component CSS or inline styles.
- Reuse the existing classes and components listed in DESIGN.md §5 (`.btn`, `.text-btn`, `.toggle`, `.input`, `WorkImage`, `CurationCover`, `EmptyState`) before creating new ones.
- Follow the motion table in DESIGN.md §3 and the ban list in §4 (no outlined boxes, no gradients or blur in UI, no middle dots or bullets, "Curation" not "exhibition").
- Run `npm run lint:design` after editing CSS and fix any new warnings.
- If a new token is truly needed, add it to `tokens.css` and the DESIGN.md table in the same change, and say why in the PR.
