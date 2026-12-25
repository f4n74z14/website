import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";

const ROOT = process.cwd();
const SRC_DIR = join(ROOT, "src");

function collectAstroFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectAstroFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".astro")) {
      results.push(full);
    }
  }
  return results;
}

const astroFiles = collectAstroFiles(SRC_DIR);

describe("Frontend component & link safety contracts", () => {
  it("routes every href-bearing button through <LinkButton> outside LinkButton.astro", () => {
    const violations: string[] = [];
    const rawButtonLinkRe = /<m3e-button\b[^>]*\bhref=/gs;

    for (const file of astroFiles) {
      const rel = relative(ROOT, file).replace(/\\/g, "/");
      if (rel === "src/components/LinkButton.astro") continue;
      const source = readFileSync(file, "utf8");
      if (rawButtonLinkRe.test(source)) {
        violations.push(rel);
      }
    }

    assert.deepEqual(
      violations,
      [],
      `Found raw <m3e-button href=...> bypassing LinkButton.astro: ${violations.join(", ")}`
    );
  });

  it("enforces rel=noopener noreferrer on every target=_blank element outside LinkButton", () => {
    const violations: string[] = [];
    const tagRe = /<([a-zA-Z0-9-]+)\b([^>]*)>/gs;

    for (const file of astroFiles) {
      const rel = relative(ROOT, file).replace(/\\/g, "/");
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(tagRe)) {
        const [, tagName, attrs] = match;
        if (tagName === "LinkButton") continue;
        if (!/\btarget=["']_blank["']/.test(attrs)) continue;
        const hasSafeRel =
          /\brel=["'][^"']*\bnoopener\b[^"']*\bnoreferrer\b[^"']*["']/.test(
            attrs
          ) ||
          /\brel=["'][^"']*\bnoreferrer\b[^"']*\bnoopener\b[^"']*["']/.test(
            attrs
          ) ||
          /\brel=\{resolvedRel\}/.test(attrs);
        if (!hasSafeRel) {
          violations.push(`${rel} (<${tagName}>)`);
        }
      }
    }

    assert.deepEqual(
      violations,
      [],
      `Found target="_blank" without rel="noopener noreferrer": ${violations.join(", ")}`
    );
  });

  it("uses <LinkButton> for the thanks page AstroPaper subCredit CTA and avoids raw <a> button regression", () => {
    const thanksSource = readFileSync(
      join(SRC_DIR, "pages/[...locale]/thanks.astro"),
      "utf8"
    );
    assert.ok(
      /<LinkButton\b[^>]*href=\{sub\.href\}/.test(thanksSource),
      "Expected AstroPaper subCredit CTA in thanks.astro to use <LinkButton>"
    );
    assert.equal(
      /<a\b[^>]*href=\{sub\.href\}/.test(thanksSource),
      false,
      "subCredit CTA in thanks.astro must not regress to a hardcoded <a> link"
    );
  });

  it("scopes LinkButton class overrides with :global() in Header and EditPost", () => {
    const header = readFileSync(
      join(SRC_DIR, "components/Header.astro"),
      "utf8"
    );
    const editPost = readFileSync(
      join(
        SRC_DIR,
        "pages/[...locale]/posts/[...slug]/_components/EditPost.astro"
      ),
      "utf8"
    );

    assert.ok(
      header.includes(":global(.nav-pill-btn)"),
      "Header.astro must use :global(.nav-pill-btn) so CSS tokens reach LinkButton"
    );
    assert.ok(
      editPost.includes(":global(.m3-edit-btn)"),
      "EditPost.astro must use :global(.m3-edit-btn) so CSS tokens reach LinkButton"
    );
  });

  it("forwards icon and trailing-icon named slots in LinkButton so Astro never drops m3e-button icons", () => {
    const linkButton = readFileSync(
      join(SRC_DIR, "components/LinkButton.astro"),
      "utf8"
    );

    assert.ok(
      linkButton.includes('slot="icon"') &&
        linkButton.includes('<slot name="icon"') &&
        linkButton.includes('Astro.slots.has("icon")'),
      'LinkButton.astro must conditionally forward the named "icon" slot to <m3e-button>'
    );
    assert.ok(
      linkButton.includes('slot="trailing-icon"') &&
        linkButton.includes('<slot name="trailing-icon"') &&
        linkButton.includes('Astro.slots.has("trailing-icon")'),
      'LinkButton.astro must conditionally forward the named "trailing-icon" slot to <m3e-button>'
    );
  });

  it("routes MDX Image components through ParallaxImage and preserves super-hover CSS gating", () => {
    const mdxContent = readFileSync(
      join(SRC_DIR, "components/MdxContent.astro"),
      "utf8"
    );
    assert.ok(
      mdxContent.includes("ParallaxImage") &&
        mdxContent.includes("Image: ParallaxImage"),
      "MdxContent.astro must map MDX <Image> to ParallaxImage.astro"
    );

    const globalCss = readFileSync(join(SRC_DIR, "styles/global.css"), "utf8");
    const typoCss = readFileSync(join(SRC_DIR, "styles/typography.css"), "utf8");
    assert.ok(
      globalCss.includes("data-super-hover-ready") &&
        globalCss.includes("data-super-hover-active") &&
        typoCss.includes("data-super-hover-ready") &&
        typoCss.includes("data-super-hover-active"),
      "global.css and typography.css must gate :hover styles behind super-hover"
    );
  });
});
