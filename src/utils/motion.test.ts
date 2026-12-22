import assert from "node:assert/strict";
import test from "node:test";
import {
  SPRING_PRESETS,
  computeFlipDelta,
  isSpringSettled,
  parseCssDurationMs,
  rubberBand,
  shouldDismissGesture,
  stepSpring,
} from "./motion";

test("stepSpring converges cleanly toward target and settles", () => {
  let state = { position: 0, velocity: 0 };
  for (let i = 0; i < 120; i++) {
    state = stepSpring(state, 100, SPRING_PRESETS.spatialFast, 1 / 60);
  }
  assert.ok(Math.abs(state.position - 100) < 0.1);
  assert.equal(isSpringSettled(state, 100, 0.2, 0.5), true);
});

test("stepSpring clamps large dt spikes to prevent instability", () => {
  const start = { position: 0, velocity: 0 };
  const large = stepSpring(start, 1, SPRING_PRESETS.press, 5);
  const capped = stepSpring(start, 1, SPRING_PRESETS.press, 0.05);
  assert.equal(Number.isFinite(large.position), true);
  assert.ok(Math.abs(large.position - capped.position) < 1e-6);
  assert.ok(Math.abs(large.velocity - capped.velocity) < 1e-6);
});

test("rubberBand resists pulls asymptotically while preserving sign", () => {
  const small = rubberBand(-20, 100);
  const large = rubberBand(-200, 100);
  assert.ok(small < 0);
  assert.ok(Math.abs(small) < 20);
  assert.ok(Math.abs(large) < 100);
  assert.ok(Math.abs(large) > Math.abs(small));
  assert.equal(rubberBand(0, 100), 0);
});

test("shouldDismissGesture requires positive drag distance and meets distance or velocity threshold", () => {
  assert.equal(shouldDismissGesture(-80, 900), false);
  assert.equal(shouldDismissGesture(10, 100), false);
  assert.equal(shouldDismissGesture(60, 0), true);
  assert.equal(shouldDismissGesture(20, 500), true);
});

test("computeFlipDelta computes center delta and scale safely", () => {
  const delta = computeFlipDelta(
    { left: 100, top: 200, width: 100, height: 40 },
    { left: 200, top: 300, width: 200, height: 80 }
  );
  assert.deepEqual(delta, { dx: -150, dy: -120, sx: 0.5, sy: 0.5 });

  const zero = computeFlipDelta(
    { left: 10, top: 20, width: 50, height: 30 },
    { left: 10, top: 20, width: 0, height: 0 }
  );
  assert.equal(zero.sx, 1);
  assert.equal(zero.sy, 1);
});

test("parseCssDurationMs converts ms/s strings and falls back safely", () => {
  assert.equal(parseCssDurationMs(" 350ms ", 200), 350);
  assert.equal(parseCssDurationMs("0.22s", 200), 220);
  assert.equal(parseCssDurationMs("0", 200), 0);
  assert.equal(parseCssDurationMs("", 200), 200);
  assert.equal(parseCssDurationMs("-50ms", 200), 200);
  assert.equal(parseCssDurationMs("invalid", 200), 200);
});
