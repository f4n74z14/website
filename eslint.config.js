import js from "@eslint/js";
import tseslint from "typescript-eslint";
import eslintPluginAstro from "eslint-plugin-astro";
import deslop from "eslint-plugin-deslop";
import slop from "eslint-plugin-slop";
import sonarjs from "eslint-plugin-sonarjs";
import betterTailwindcss from "eslint-plugin-better-tailwindcss";

export default [
  {
    ignores: [
      "dist/**",
      ".astro/**",
      "public/pagefind/**",
      ".playwright-cli/**",
      ".stryker-tmp/**",
      "reports/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...eslintPluginAstro.configs.recommended,
  deslop.configs.recommended,
  {
    files: ["**/*.cjs"],
    languageOptions: {
      sourceType: "commonjs",
      globals: {
        module: "readonly",
        require: "readonly",
      },
    },
  },
  {
    plugins: {
      slop,
      sonarjs,
      "better-tailwindcss": betterTailwindcss,
    },
    settings: {
      "better-tailwindcss": {
        entryPoint: "src/styles/global.css",
      },
    },
    rules: {
      "no-console": "error",
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "no-var": "error",
      "prefer-const": "error",
      eqeqeq: ["error", "smart"],
      "no-else-return": "error",
      "no-useless-return": "error",
      "no-unneeded-ternary": "error",
      "object-shorthand": "error",
      "slop/no-chained-type-assertions": "error",
      "slop/no-static-only-class": "error",
      "slop/no-trivial-functions": "warn",
      "slop/no-trivial-type-aliases": "warn",
      "slop/max-comment-length": ["warn", { maximumWords: 30 }],
      "sonarjs/no-duplicate-string": "off",
      "sonarjs/no-identical-functions": "error",
      "sonarjs/no-collapsible-if": "error",
      "sonarjs/no-redundant-boolean": "error",
      "sonarjs/prefer-immediate-return": "error",
      "sonarjs/cognitive-complexity": ["error", 20],
      // Prettier owns class order and wrapping; ESLint checks correctness and canonical Tailwind v4 usage.
      "better-tailwindcss/no-deprecated-classes": "error",
      "better-tailwindcss/no-duplicate-classes": "error",
      "better-tailwindcss/no-unnecessary-whitespace": "error",
      "better-tailwindcss/enforce-canonical-classes": "error",
      "better-tailwindcss/no-concatenated-classes": "error",
      "better-tailwindcss/no-conflicting-classes": "error",
      "better-tailwindcss/enforce-shorthand-classes": "error",
      "better-tailwindcss/enforce-consistent-variable-syntax": "error",
    },
  },
  {
    files: ["**/*.astro"],
    languageOptions: {
      parserOptions: {
        parser: tseslint.parser,
      },
    },
    rules: {
      "astro/no-unused-css-selector": "warn",
    },
  },
  {
    // Dynamic aria-expanded/data-open/data-state/data-flip-active/data-active/data-complete attributes and compiled SVG selectors are toggled at runtime.
    files: [
      "src/components/MusicPlayer.astro",
      "src/components/Header.astro",
      "src/layouts/PostLayout.astro",
    ],
    rules: {
      "astro/no-unused-css-selector": "off",
    },
  },
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: {
      parser: tseslint.parser,
    },
  },
  {
    files: ["**/*.mjs", "**/*.js", "copy-pagefind.mjs"],
    languageOptions: {
      globals: {
        console: "readonly",
        process: "readonly",
        URL: "readonly",
      },
    },
  },
  {
    files: ["src/scripts/**/*.ts", "src/utils/client.ts"],
    languageOptions: {
      globals: {
        window: "readonly",
        document: "readonly",
        navigator: "readonly",
        history: "readonly",
        location: "readonly",
        localStorage: "readonly",
        sessionStorage: "readonly",
        requestAnimationFrame: "readonly",
        cancelAnimationFrame: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        getComputedStyle: "readonly",
        matchMedia: "readonly",
        performance: "readonly",
        fetch: "readonly",
        AbortController: "readonly",
        DOMParser: "readonly",
        customElements: "readonly",
        Event: "readonly",
        MouseEvent: "readonly",
        PointerEvent: "readonly",
        KeyboardEvent: "readonly",
        ToggleEvent: "readonly",
        Animation: "readonly",
        CSSAnimation: "readonly",
        Element: "readonly",
        Node: "readonly",
        HTMLElement: "readonly",
        HTMLButtonElement: "readonly",
        HTMLAnchorElement: "readonly",
        HTMLInputElement: "readonly",
        HTMLDetailsElement: "readonly",
        HTMLImageElement: "readonly",
        HTMLCanvasElement: "readonly",
        HTMLAudioElement: "readonly",
        HTMLPreElement: "readonly",
        SVGElement: "readonly",
        SVGSVGElement: "readonly",
        SVGPathElement: "readonly",
        SVGStopElement: "readonly",
        SVGRectElement: "readonly",
        Storage: "readonly",
        ViewTransition: "readonly",
        ViewTransitionUpdateCallback: "readonly",
      },
    },
  },
];
