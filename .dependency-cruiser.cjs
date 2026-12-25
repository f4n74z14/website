/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment: "Prevent circular dependencies across the codebase.",
      from: {},
      to: {
        circular: true,
      },
    },
    {
      name: "pure-utils-no-astro-runtime",
      severity: "error",
      comment:
        "Pure domain/FSM/math modules in src/utils must stay independent of Astro runtime modules.",
      from: {
        path: "^src/utils/",
        pathNot: [
          "\\.test\\.ts$",
          "^src/utils/(getPostPaths|getSortedPosts|getUniqueTags|localeUrl|postFilter)\\.ts$",
        ],
      },
      to: {
        path: "^astro:",
      },
    },
    {
      name: "pure-utils-no-client-dom",
      severity: "error",
      comment:
        "Pure domain/FSM/math modules in src/utils must not depend on DOM adapter client.ts or src/scripts.",
      from: {
        path: "^src/utils/",
        pathNot: ["\\.test\\.ts$", "^src/utils/client\\.ts$"],
      },
      to: {
        path: "^src/(scripts/|utils/client\\.ts$)",
      },
    },
    {
      name: "utils-no-ui-layer",
      severity: "error",
      comment: "Utilities must never import pages, layouts, or components.",
      from: {
        path: "^src/utils/",
      },
      to: {
        path: "^src/(pages|layouts|components)/",
      },
    },
    {
      name: "scripts-no-ui-layer",
      severity: "error",
      comment:
        "Client scripts must not import Astro pages, layouts, or components.",
      from: {
        path: "^src/scripts/",
      },
      to: {
        path: "^src/(pages|layouts|components)/",
      },
    },
  ],
  options: {
    doNotFollow: {
      path: "node_modules",
    },
    exclude: {
      path: "^(dist|\\.astro|public/pagefind|\\.stryker-tmp|reports)/",
    },
    tsConfig: {
      fileName: "tsconfig.json",
    },
    enhancedResolveOptions: {
      extensions: [".ts", ".tsx", ".js", ".mjs", ".astro"],
    },
  },
};
