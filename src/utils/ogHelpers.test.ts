import test from "node:test";
import assert from "node:assert/strict";
import { computeOgTitleSize, truncateOgDescription } from "./ogHelpers.ts";

test("computeOgTitleSize scales down gracefully for longer headlines", () => {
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
