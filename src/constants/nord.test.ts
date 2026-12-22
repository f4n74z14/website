import test from "node:test";
import assert from "node:assert/strict";
import { nordPalette, nordRgba, ogSurface } from "./nord.ts";

test("nordRgba converts palette hex tokens to rgba strings", () => {
  assert.equal(nordRgba(nordPalette[8], 0.22), "rgba(136, 192, 208, 0.22)");
  assert.equal(nordRgba(nordPalette[0], 0), "rgba(46, 52, 64, 0)");
  assert.equal(nordRgba(ogSurface.card, 0.36), "rgba(53, 60, 74, 0.36)");
});

test("nordPalette defines all 16 Nord palette entries", () => {
  for (let i = 0; i <= 15; i += 1) {
    const key = i as keyof typeof nordPalette;
    assert.match(nordPalette[key], /^#[0-9a-f]{6}$/i);
  }
});
