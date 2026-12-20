import assert from "node:assert/strict";
import test from "node:test";
import { getFlowIconPaths, resolveFlowTone } from "./flow";

test("resolveFlowTone defaults to frost and accepts supported tones", () => {
  assert.equal(resolveFlowTone(), "frost");
  assert.equal(resolveFlowTone("amber"), "amber");
  assert.equal(resolveFlowTone("coral"), "coral");
  assert.equal(resolveFlowTone("sage"), "sage");
  assert.equal(resolveFlowTone("plum"), "plum");
  assert.equal(resolveFlowTone("neutral"), "neutral");
});

test("getFlowIconPaths returns SVG paths for known icons and null otherwise", () => {
  for (const icon of [
    "compass",
    "friction",
    "terminal",
    "spark",
    "check",
    "loop",
  ] as const) {
    const paths = getFlowIconPaths(icon);
    assert.ok(Array.isArray(paths) && paths.length > 0);
  }
  assert.equal(getFlowIconPaths(undefined), null);
});
