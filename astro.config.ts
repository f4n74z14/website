import { defineConfig, envField, svgoOptimizer } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import { rehypeHeadingIds, unified } from "@astrojs/markdown-remark";
import rehypeCallouts from "rehype-callouts";
import rehypeExternalLinks from "rehype-external-links";
import {
  transformerNotationDiff,
  transformerNotationHighlight,
  transformerNotationWordHighlight,
} from "@shikijs/transformers";
import { transformerFileName } from "./src/utils/transformers/fileName";
import { rehypeTableWrapper } from "./src/utils/rehypeTableWrapper";
import { rehypeInlineToc } from "./src/utils/rehypeInlineToc";
import { rehypeFootnoteLabel } from "./src/utils/rehypeFootnoteLabel";
import { rehypeCalloutLabels } from "./src/utils/rehypeCalloutLabels";
import { rehypeFootnoteKeepTogether } from "./src/utils/rehypeFootnoteKeepTogether";
import { rehypeHeadingLinks } from "./src/utils/rehypeHeadingLinks";
import { rehypeTaskListLabels } from "./src/utils/rehypeTaskListLabels";
import { DEFAULT_LOCALE, LOCALES } from "./src/i18n/locales";
import ruStrings from "./src/i18n/lang/ru";
import enStrings from "./src/i18n/lang/en";
import config from "./astro-paper.config";

export default defineConfig({
  site: config.site.url,
  build: {
    inlineStylesheets: "always",
  },
  image: {
    layout: "constrained",
    breakpoints: [400, 680, 960, 1280],
  },
  integrations: [
    mdx(),
    sitemap({
      filter: page =>
        !/\/(404|test)\/?$/.test(page) &&
        (config.features?.showArchives !== false ||
          !/\/archives\/?$/.test(page)),
    }),
  ],
  i18n: {
    locales: [...LOCALES],
    defaultLocale: DEFAULT_LOCALE,
    routing: {
      prefixDefaultLocale: false,
    },
  },
  markdown: {
    processor: unified({
      rehypePlugins: [
        [
          rehypeFootnoteLabel,
          {
            ru: ruStrings.post.footnoteLabel,
            en: enStrings.post.footnoteLabel,
          },
        ],
        rehypeFootnoteKeepTogether,
        rehypeHeadingIds,
        rehypeInlineToc,
        [
          rehypeHeadingLinks,
          {
            ru: ruStrings.a11y.linkToSection,
            en: enStrings.a11y.linkToSection,
          },
        ],
        rehypeCallouts,
        [
          rehypeCalloutLabels,
          {
            ru: ruStrings.callouts,
            en: enStrings.callouts,
          },
        ],
        rehypeTaskListLabels,
        rehypeTableWrapper,
        [
          rehypeExternalLinks,
          {
            target: "_blank",
            rel: ["nofollow", "noopener", "noreferrer"],
          },
        ],
      ],
    }),
    shikiConfig: {
      themes: { light: "nord", dark: "nord" },
      defaultColor: false,
      wrap: false,
      transformers: [
        transformerFileName(),
        transformerNotationHighlight(),
        transformerNotationWordHighlight(),
        transformerNotationDiff({ matchAlgorithm: "v3" }),
      ],
    },
  },
  vite: {
    plugins: [
      tailwindcss(),
      {
        name: "strip-onnxruntime-assets",
        enforce: "pre",
        apply: "build",
        resolveId(id) {
          if (id === "onnxruntime-web" || id.startsWith("onnxruntime-web/")) {
            return "\0virtual:disabled-onnxruntime";
          }
          return null;
        },
        load(id) {
          if (id === "\0virtual:disabled-onnxruntime") {
            return 'export const env = { get webgpu() { throw new Error("ONNX Runtime is omitted from static builds; provide a precompiled src-depth map."); } };';
          }
          return null;
        },
        transform(code, id) {
          if (id.includes("img-auto-parallax") && code.includes(".onnx")) {
            return {
              code: code.replace(
                /new URL\(["'][^"']+\.onnx["'],\s*import\.meta\.url\)/g,
                '""'
              ),
              map: null,
            };
          }
          return null;
        },
      },
    ],
    build: {
      assetsInlineLimit: 4096,
      cssCodeSplit: true,
      cssMinify: "lightningcss",
      modulePreload: { polyfill: false },
      reportCompressedSize: false,
      sourcemap: false,
    },
    environments: {
      client: {
        build: {
          minify: "oxc",
          rolldownOptions: {
            output: {
              comments: false,
              codeSplitting: {
                minSize: 4096,
                groups: [
                  {
                    name: "app-shell",
                    test: /src[\\/](scripts[\\/]navigation|utils[\\/]client)/,
                    priority: 10,
                  },
                ],
              },
            },
          },
        },
      },
    },
    server: {
      host: "0.0.0.0",
      port: 3000,
      allowedHosts: true,
    },
  },
  env: {
    schema: {
      PUBLIC_GOOGLE_SITE_VERIFICATION: envField.string({
        access: "public",
        context: "client",
        optional: true,
      }),
    },
  },
  experimental: {
    svgOptimizer: svgoOptimizer({
      plugins: [
        {
          name: "preset-default",
          params: {
            overrides: {
              cleanupIds: false,
              removeHiddenElems: false,
              removeUselessDefs: false,
              removeEmptyContainers: false,
              removeEmptyAttrs: false,
            },
          },
        },
      ],
    }),
  },
});
