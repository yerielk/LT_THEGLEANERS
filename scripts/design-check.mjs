#!/usr/bin/env node
/**
 * Checks the lines a change adds against the mechanical rules in docs/design-guidelines.md.
 * Usage: node scripts/design-check.mjs [base-ref]   (default origin/main). Exits 1 when a rule is broken.
 */
import { execFileSync } from "node:child_process";

const base = process.argv[2] || process.env.DESIGN_BASE || "origin/main";
const diff = execFileSync("git", ["diff", "--unified=0", "--no-color", `${base}...HEAD`, "--", "src", "public/curation", "mcp"], { encoding: "utf8", maxBuffer: 64 << 20 });

const RULES = [
  { id: "dash", test: /[—–]/, files: /\.(tsx|ts|js|html|css|md)$/, skip: /^\s*(\/\/|\*|\/\*|#)/, msg: "em/en dash in text people read: use a comma, colon or parentheses" },
  { id: "gradient", test: /(linear|radial|conic)-gradient\(/, files: /\.(css|tsx|html|js)$/, msg: "gradient: keep colour flat" },
  { id: "pill", test: /border-radius\s*:\s*(50%|9{2,}px)|borderRadius\s*:\s*["']?(50%|9{2,})/, files: /\.(css|tsx|html|js)$/, msg: "pill or dot shape: labels and chips stay square" },
  { id: "serif", test: /Instrument Serif|Gowun Batang|MaruBuri|Noto Serif|Cormorant|font-style:\s*italic|fontStyle:\s*["']italic/, files: /^(src\/(app|components)\/.*\.(css|tsx)|public\/curation\/(shared\/.*\.css|[^/]+\.html))$/, msg: "serif face or italic: the site and templates are gothic by default" },
  { id: "spacing", test: /(?<![-\w])gap:\s*(6|10|14|18|22|26|28|36)px/, files: /\.css$/, msg: "spacing off the 8px scale: use --sp-* tokens" },
  { id: "middot", test: /[·•]/, files: /\.(tsx|ts|html|js)$/, skip: /^\s*(\/\/|\*|\/\*)/, msg: "middot or bullet as a separator: use a slash" },
];

let file = "", line = 0;
const problems = [];
for (const raw of diff.split("\n")) {
  if (raw.startsWith("+++ ")) { file = raw.slice(6); continue; }
  const h = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
  if (h) { line = +h[1]; continue; }
  if (!raw.startsWith("+") || raw.startsWith("+++")) { continue; }
  const text = raw.slice(1);
  for (const r of RULES) {
    if (!r.files.test(file) || (r.skip && r.skip.test(text))) continue;
    if (r.test.test(text)) problems.push(`${file}:${line}  ${r.msg}\n    ${text.trim().slice(0, 140)}`);
  }
  line++;
}

if (problems.length) {
  console.error(`Design check: ${problems.length} problem(s) in added lines (see docs/design-guidelines.md)\n`);
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("Design check: added lines follow docs/design-guidelines.md");
