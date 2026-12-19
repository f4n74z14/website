import test from "node:test";
import assert from "node:assert/strict";
import {
  getDialogBubbleRadiusClass,
  getSpeakerInitial,
  resolveDialogTone,
} from "./dialog";

test("getSpeakerInitial extracts uppercase first grapheme for Cyrillic and Latin names", () => {
  assert.equal(getSpeakerInitial("Иван"), "И");
  assert.equal(getSpeakerInitial("  петр Семеныч"), "П");
  assert.equal(getSpeakerInitial("Sashok"), "S");
  assert.equal(getSpeakerInitial("   "), "?");
});

test("resolveDialogTone preserves explicit tone and defaults by side", () => {
  assert.equal(resolveDialogTone("start"), "frost");
  assert.equal(resolveDialogTone("end"), "neutral");
  assert.equal(resolveDialogTone("start", "sage"), "sage");
  assert.equal(resolveDialogTone("end", "plum"), "plum");
});

test("getDialogBubbleRadiusClass uses logical corners for RTL compatibility", () => {
  assert.equal(
    getDialogBubbleRadiusClass("start"),
    "rounded-[22px] rounded-es-[6px]"
  );
  assert.equal(
    getDialogBubbleRadiusClass("end"),
    "rounded-[22px] rounded-ee-[6px]"
  );
  assert.equal(
    getDialogBubbleRadiusClass("start", true),
    "rounded-[22px] rounded-ss-[6px] rounded-es-[6px]"
  );
  assert.equal(
    getDialogBubbleRadiusClass("end", true),
    "rounded-[22px] rounded-se-[6px] rounded-ee-[6px]"
  );
});
