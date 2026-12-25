/** @type {import('@stryker-mutator/core').PartialStrykerOptions} */
export default {
  packageManager: "npm",
  testRunner: "command",
  commandRunner: {
    command:
      "node ./node_modules/tsx/dist/cli.mjs --test --test-reporter=dot src/utils/overlayFsm.test.ts src/utils/musicPlayerFsm.test.ts src/utils/lightboxFsm.test.ts src/utils/streakFsm.test.ts src/utils/properties.test.ts",
  },
  coverageAnalysis: "off",
  incremental: true,
  incrementalFile: ".stryker-tmp/incremental.json",
  tempDirName: ".stryker-tmp/sandbox",
  cleanTempDir: true,
  ignorePatterns: [
    ".agents",
    ".claude",
    ".astro",
    ".stryker-tmp",
    ".playwright-cli",
    "dist",
    "reports",
    "public",
    "design",
    "scripts",
    "src/content",
    "src/assets",
  ],
  concurrency: 2,
  timeoutMS: 10000,
  mutator: {
    excludedMutations: [
      "StringLiteral",
      "ObjectLiteral",
      "BlockStatement",
      "ArrayDeclaration",
    ],
  },
  mutate: [
    "src/utils/lightboxFsm.ts",
    "src/utils/streakFsm.ts",
  ],
  reporters: ["clear-text"],
  thresholds: {
    high: 80,
    low: 60,
    break: 60,
  },
};
