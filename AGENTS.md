<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Design rules

Follow `docs/design-guidelines.md` for any UI, copy or curation-template change: flat colour, no pills or dots, Hangul in Pretendard gothic only
(Latin keeps Instrument Serif and Instrument Sans; no myeongjo), the 12-column grid with the 8px spacing scale, hover as the main motion, and no em dashes in text people read. Run
`npm run design:check` before opening a pull request; the "design check" workflow runs it on every pull request.
