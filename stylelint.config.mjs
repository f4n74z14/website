export default {
  extends: ["stylelint-config-tailwindcss"],
  plugins: ["stylelint-declaration-strict-value"],
  ignoreFiles: [
    "dist/**",
    ".astro/**",
    "public/pagefind/**",
    "node_modules/**",
    ".playwright-cli/**",
    ".stryker-tmp/**",
    "reports/**",
    "_sandbox/**",
    // Token source layer defines raw primitives, Nord palette, and M3E scale values.
    "src/styles/theme.css",
    // Pure keyframe definitions reference design motion tokens directly.
    "src/styles/motion.css",
  ],
  rules: {
    "no-empty-source": null,
    "color-no-hex": true,
    "at-rule-no-unknown": [
      true,
      {
        ignoreAtRules: [
          "theme",
          "plugin",
          "custom-variant",
          "utility",
          "apply",
          "variant",
          "source",
          "reference",
          "config",
          "layer",
        ],
      },
    ],
    "selector-pseudo-class-no-unknown": [
      true,
      {
        ignorePseudoClasses: ["global", "is", "has", "where", "defined"],
      },
    ],
    "declaration-property-value-disallowed-list": {
      "/^(transition|animation)-duration$/": [/\b0*[1-9]\d*(\.\d+)?m?s\b/],
    },
    "scale-unlimited/declaration-strict-value": [
      [
        "/color$/",
        "border-radius",
        "transition-duration",
        "animation-duration",
      ],
      {
        disableFix: true,
        ignoreValues: [
          "/^var\\(/",
          "/^calc\\(/",
          "/^color-mix\\(/",
          "/^env\\(/",
          "transparent",
          "currentColor",
          "inherit",
          "initial",
          "unset",
          "none",
          "auto",
          "0",
          "0px",
          "0rem",
          "0ms",
          "0s",
        ],
        ignoreFunctions: false,
      },
    ],
  },
  overrides: [
    {
      files: ["**/*.astro"],
      customSyntax: "postcss-html",
    },
  ],
};
