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
    const typoCss = readFileSync(
      join(SRC_DIR, "styles/typography.css"),
      "utf8"
    );
    assert.ok(
      globalCss.includes("data-super-hover-ready") &&
        globalCss.includes("data-super-hover-active") &&
        typoCss.includes("data-super-hover-ready") &&
        typoCss.includes("data-super-hover-active"),
      "global.css and typography.css must gate :hover styles behind super-hover"
    );
  });

  it("preserves prose spacing and sizing contracts for ParallaxImage, TextRight, and linked skeletons", () => {
    const parallaxAstro = readFileSync(
      join(SRC_DIR, "components/ParallaxImage.astro"),
      "utf8"
    );
    const typoCss = readFileSync(
      join(SRC_DIR, "styles/typography.css"),
      "utf8"
    );
    const imageSkeleton = readFileSync(
      join(SRC_DIR, "scripts/imageSkeleton.ts"),
      "utf8"
    );

    assert.ok(
      parallaxAstro.includes('"--iap-width"') &&
        parallaxAstro.includes('"--iap-aspect"') &&
        parallaxAstro.includes("style={parallaxStyle}"),
      "ParallaxImage.astro must pass --iap-width and --iap-aspect to <img-auto-parallax>"
    );
    assert.ok(
      /img-auto-parallax\s*\{[^}]*margin-block:\s*2em;/s.test(typoCss) &&
        /figure\s*>\s*img-auto-parallax\s*\{[^}]*margin-block:\s*0;/s.test(
          typoCss
        ) &&
        /\.text-right\s*\{[^}]*margin-block:\s*1\.25rem;/s.test(typoCss),
      "typography.css must apply prose vertical spacing to img-auto-parallax and .text-right while resetting figure children"
    );
    assert.ok(
      typoCss.includes(
        "a:has(> img, > img-auto-parallax, > .image-skeleton-wrap)"
      ),
      "typography.css must lay out media-wrapping anchors as fit-content blocks"
    );
    assert.ok(
      imageSkeleton.includes("wrap.style.width = `${attrW}px`") &&
        imageSkeleton.includes('wrap.style.maxWidth = "100%"'),
      "imageSkeleton.ts must use explicit pixel width with maxWidth: 100% to prevent 0x0 collapse inside anchors"
    );
  });

  it("keeps MusicButton and MusicPlayer shape morphs synchronized without loading squircle resets", () => {
    const motionScript = readFileSync(
      join(SRC_DIR, "scripts/motion.ts"),
      "utf8"
    );
    const musicScript = readFileSync(
      join(SRC_DIR, "scripts/musicPlayer.ts"),
      "utf8"
    );

    assert.ok(
      motionScript.includes("ensureSharedMorphTimeline") &&
        motionScript.includes("MORPH_SPIN_PERIOD_MS") &&
        motionScript.includes("else if (nextTarget > 0)") &&
        motionScript.includes(
          "buildMorphPolygonString(nextTarget, { cornerRatio })"
        ),
      "motion.ts must share one morph/spin timeline across active controls and pin clipPath when durationMs === 0 for non-zero targets"
    );
    assert.ok(
      musicScript.includes("if (audio.readyState >= 3)") &&
        musicScript.includes("!(playbackFsm.isBuffering() && shouldAutoPlay)"),
      "musicPlayer.ts must avoid premature playing/paused flashes while autoplay buffering is in flight"
    );
  });

  it("renders parallax poster + depth preload immediately and extends skeletons to img-auto-parallax", () => {
    const parallaxAstro = readFileSync(
      join(SRC_DIR, "components/ParallaxImage.astro"),
      "utf8"
    );
    const parallaxScript = readFileSync(
      join(SRC_DIR, "scripts/parallaxImages.ts"),
      "utf8"
    );
    const imageSkeleton = readFileSync(
      join(SRC_DIR, "scripts/imageSkeleton.ts"),
      "utf8"
    );
    const lightboxScript = readFileSync(
      join(SRC_DIR, "scripts/lightbox.ts"),
      "utf8"
    );
    const typoCss = readFileSync(
      join(SRC_DIR, "styles/typography.css"),
      "utf8"
    );

    assert.ok(
      parallaxAstro.includes('data-parallax-poster="true"') &&
        parallaxAstro.includes('rel="preload"') &&
        parallaxAstro.includes('crossorigin="anonymous"'),
      "ParallaxImage.astro must emit a native poster <img> and crossorigin depth preload inside <img-auto-parallax>"
    );
    assert.ok(
      parallaxScript.includes('document.readyState !== "loading"'),
      "parallaxImages.ts must start importing img-auto-parallax/define immediately without waiting for astro:page-load"
    );
    assert.ok(
      imageSkeleton.includes("img-auto-parallax") &&
        imageSkeleton.includes("data-parallax-poster") &&
        imageSkeleton.includes('media.getAttribute("alt")'),
      "imageSkeleton.ts must attach skeletons to img-auto-parallax and read alt via getAttribute before upgrade"
    );
    assert.ok(
      lightboxScript.includes("img:not([data-parallax-poster])"),
      "lightbox.ts must exclude internal data-parallax-poster fallbacks from Lightbox bindings"
    );
    assert.ok(
      typoCss.includes("img-auto-parallax > img[data-parallax-poster]") &&
        typoCss.includes(".image-skeleton-wrap > :is(img, img-auto-parallax)"),
      "typography.css must reset poster margins/filters and style img-auto-parallax inside .image-skeleton-wrap"
    );
  });
});
