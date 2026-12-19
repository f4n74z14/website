import test from "node:test";
import assert from "node:assert/strict";
import {
  buildOgImageAlt,
  computeOgTitleSize,
  formatOgLocale,
  truncateOgDescription,
} from "./ogHelpers.ts";

test("computeOgTitleSize scales down gracefully for longer headlines beside the mascot", () => {
  assert.equal(computeOgTitleSize("Short title", 60), 60);
  assert.equal(
    computeOgTitleSize("Автостопом по языкам программирования", 58),
    50
  );
  assert.equal(
    computeOgTitleSize(
      "A remarkably long headline that needs extra room to fit cleanly inside the card",
      58
    ),
    44
  );
  assert.equal(computeOgTitleSize("Difficulty Levels in Games", 58), 50);
});

test("truncateOgDescription normalizes whitespace and breaks on word boundary", () => {
  assert.equal(truncateOgDescription("  Hello   world  ", 40), "Hello world");
  assert.equal(
    truncateOgDescription(
      "Какие вопросы стоит задать? Почему не стоит стыдиться читов в одиночных играх?",
      48
    ),
    "Какие вопросы стоит задать? Почему не стоит…"
  );
});

test("buildOgImageAlt combines title and description without duplicating identical text", () => {
  assert.equal(
    buildOgImageAlt("Limit of fantazia", "A small blog"),
    "Limit of fantazia — A small blog"
  );
  assert.equal(buildOgImageAlt("About", "about"), "About");
  assert.equal(buildOgImageAlt("Only title"), "Only title");
});

test("formatOgLocale maps site locales to Open Graph territory codes", () => {
  assert.equal(formatOgLocale("ru"), "ru_RU");
  assert.equal(formatOgLocale("en"), "en_US");
  assert.equal(formatOgLocale("de"), "de");
});
