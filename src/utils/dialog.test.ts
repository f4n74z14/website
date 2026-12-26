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
    "rounded-(--md-sys-shape-corner-large-increased) rounded-es-(--md-sys-shape-corner-small)"
  );
  assert.equal(
    getDialogBubbleRadiusClass("end"),
    "rounded-(--md-sys-shape-corner-large-increased) rounded-ee-(--md-sys-shape-corner-small)"
  );
  assert.equal(
    getDialogBubbleRadiusClass("start", true),
    "rounded-(--md-sys-shape-corner-large-increased) rounded-ss-(--md-sys-shape-corner-small) rounded-es-(--md-sys-shape-corner-small)"
  );
  assert.equal(
    getDialogBubbleRadiusClass("end", true),
    "rounded-(--md-sys-shape-corner-large-increased) rounded-se-(--md-sys-shape-corner-small) rounded-ee-(--md-sys-shape-corner-small)"
  );
});
