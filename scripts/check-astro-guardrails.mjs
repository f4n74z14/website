import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const SRC_DIR = join(ROOT, "src");

function collectAstroFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectAstroFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".astro")) {
      out.push(full);
    }
  }
  return out;
}

const ARBITRARY_TW_RE =
  /-\[(?:#[0-9a-fA-F]{3,8}|[0-9]+(?:\.[0-9]+)?(?:px|rem|em))\]/g;
const STATIC_STYLE_ATTR_RE = /\bstyle\s*=\s*"([^"]*)"/g;
const STATIC_SVG_TAG_RE = /<svg\b[^>]*>/g;
const INLINE_SVG_ALLOWED = new Set([
  "src/components/CreditCard.astro",
  "src/components/Flow.astro",
  "src/components/FlowStep.astro",
]);

const errors = [];

for (const file of collectAstroFiles(SRC_DIR)) {
  const rel = relative(ROOT, file).replace(/\\/g, "/");
  const source = readFileSync(file, "utf8");
  const lines = source.split("\n");

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const twMatches = line.match(ARBITRARY_TW_RE);
    if (twMatches) {
      errors.push(
        `${rel}:${i + 1} arbitrary Tailwind value (${twMatches.join(", ")}) — use theme tokens`
      );
    }
    const styleMatches = [...line.matchAll(STATIC_STYLE_ATTR_RE)];
    for (const m of styleMatches) {
      errors.push(
        `${rel}:${i + 1} static inline style="${m[1]}" — move styles to CSS tokens/classes`
      );
    }
    if (!INLINE_SVG_ALLOWED.has(rel) && STATIC_SVG_TAG_RE.test(line)) {
      errors.push(
        `${rel}:${i + 1} inline <svg> tag — move SVGs into src/assets/icons/*.svg`
      );
    }
    STATIC_SVG_TAG_RE.lastIndex = 0;
  }
}

if (errors.length > 0) {
  process.stderr.write(`${errors.join("\n")}\n`);
  process.exit(1);
}

process.stdout.write("Astro template guardrails passed.\n");
