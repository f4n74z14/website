import test from "node:test";
import assert from "node:assert/strict";
import { resolveDefaultOgImagePath } from "./resolveDefaultOgImagePath";
import type { ResolvedAstroPaperConfig } from "@/types/config";

const baseConfig: ResolvedAstroPaperConfig = {
  site: {
    url: "https://example.com/",
    title: "Test",
    description: "Desc",
    author: "Author",
    lang: "ru",
    timezone: "UTC",
    dir: "ltr",
    ogImage: "default-og.webp",
  },
  posts: { perPage: 6, perIndex: 4, scheduledPostMargin: 0 },
  features: {
    lightAndDarkMode: true,
    dynamicOgImage: true,
    showArchives: true,
    showBackButton: true,
    editPost: { enabled: false },
    search: "pagefind",
    toc: true,
  },
  socials: [],
  shareLinks: [],
};

test("resolveDefaultOgImagePath resolves existing public file or dynamic locale fallback", () => {
  assert.equal(
    resolveDefaultOgImagePath(baseConfig, "en"),
    "/default-og.webp"
  );

  const missingPublicConfig: ResolvedAstroPaperConfig = {
    ...baseConfig,
    site: { ...baseConfig.site, ogImage: "missing.png" },
  };
  assert.equal(resolveDefaultOgImagePath(missingPublicConfig, "ru"), "/og.png");
  assert.equal(
    resolveDefaultOgImagePath(missingPublicConfig, "en"),
    "/en/og.png"
  );
});

test("resolveDefaultOgImagePath rejects path traversal in site.ogImage", () => {
  const badConfig: ResolvedAstroPaperConfig = {
    ...baseConfig,
    site: { ...baseConfig.site, ogImage: "../secret.png" },
  };
  assert.throws(() => resolveDefaultOgImagePath(badConfig, "ru"));
});
