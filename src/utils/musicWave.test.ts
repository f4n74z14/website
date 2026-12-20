import test from "node:test";
import assert from "node:assert/strict";
import {
  buildWavePath,
  FLAT_STROKE_WIDTH,
  getSeekPhaseOffset,
  getThumbGapMetrics,
  getWaveStrokeWidth,
  getWaveWidthFactor,
  MIN_WAVE_START_WIDTH,
  MIN_WAVE_STOP_WIDTH,
  shouldAnimateWave,
  stepSeekProgress,
  stepWaveMorph,
  WAVE_STROKE_WIDTH,
} from "./musicWave";

test("buildWavePath returns empty string for non-positive or narrower-than-stroke widths", () => {
  assert.equal(buildWavePath({ width: 0, phase: 0 }), "");
  assert.equal(buildWavePath({ width: -10, phase: 0 }), "");
  assert.equal(buildWavePath({ width: 2, phase: 0, strokeWidth: 2.6 }), "");
  assert.equal(buildWavePath({ width: Number.NaN, phase: 0 }), "");
});

test("buildWavePath keeps both rounded-cap endpoints strictly inside bounds and tapered to midline", () => {
  const strokeWidth = 2.6;
  const width = 120;
  const centerY = 6;
  const d = buildWavePath({ width, phase: 1.2, strokeWidth, centerY });
  const coords = [
    ...d.matchAll(/[ML]\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g),
  ].map(m => ({ x: Number(m[1]), y: Number(m[2]) }));

  assert.ok(coords.length > 10);
  const first = coords[0];
  const last = coords[coords.length - 1];
  assert.equal(first.x, 1.3);
  assert.equal(first.y, centerY);
  assert.equal(last.x, 118.7);
  assert.equal(last.y, centerY);

  // Middle points must oscillate beyond the flat midline.
  assert.ok(coords.some(p => Math.abs(p.y - centerY) > 1.5));
});

test("buildWavePath emits a minimal flat segment when amplitude is zero", () => {
  const d = buildWavePath({
    width: 100,
    phase: 2.5,
    amplitude: 0,
    strokeWidth: FLAT_STROKE_WIDTH,
    centerY: 6,
  });
  assert.equal(d, "M 2.00 6.00 L 98.00 6.00");
});

test("buildWavePath emits a valid zero-length dot path when width matches strokeWidth", () => {
  const d = buildWavePath({
    width: 2.6,
    phase: 0,
    strokeWidth: 2.6,
    centerY: 6,
  });
  assert.equal(d, "M 1.30 6.00 L 1.30 6.00");
});

test("getWaveStrokeWidth interpolates smoothly and clamps to [0, 1]", () => {
  assert.equal(getWaveStrokeWidth(-1), FLAT_STROKE_WIDTH);
  assert.equal(getWaveStrokeWidth(0), FLAT_STROKE_WIDTH);
  assert.equal(getWaveStrokeWidth(1), WAVE_STROKE_WIDTH);
  assert.equal(getWaveStrokeWidth(2), WAVE_STROKE_WIDTH);
  assert.equal(
    getWaveStrokeWidth(0.5),
    (FLAT_STROKE_WIDTH + WAVE_STROKE_WIDTH) / 2
  );
});

test("stepWaveMorph rises with subtle bounded spring overshoot and settles cleanly to rest when paused", () => {
  let current = { morph: 0, velocity: 0, phase: 0 };
  let peakMorph = 0;

  for (let i = 0; i < 90; i++) {
    const res = stepWaveMorph(current, 1, 1 / 60);
    assert.equal(res.settled, false);
    if (res.state.morph > peakMorph) peakMorph = res.state.morph;
    current = res.state;
  }

  assert.ok(peakMorph > 1.0 && peakMorph <= 1.08);
  assert.equal(current.morph, 1);
  assert.equal(current.velocity, 0);
  assert.ok(current.phase > 0);

  let settled = false;
  const phaseAtPause = current.phase;
  let phaseMovedWhileSettling = false;

  for (let i = 0; i < 90; i++) {
    const res = stepWaveMorph(current, 0, 1 / 60);
    assert.ok(res.state.morph >= 0);
    if (res.state.phase !== phaseAtPause) phaseMovedWhileSettling = true;
    current = res.state;
    if (res.settled) {
      settled = true;
      break;
    }
  }

  assert.equal(settled, true);
  assert.equal(current.morph, 0);
  assert.equal(current.velocity, 0);
  assert.equal(phaseMovedWhileSettling, true);
});

test("getThumbGapMetrics keeps symmetrical gaps around the thumb center across 0%, 50%, and 100%", () => {
  const start = getThumbGapMetrics(200, 0);
  assert.equal(start.thumbLeft, 0);
  assert.equal(start.activeWidth, 0);
  assert.ok(start.inactiveLeft > 0 && start.inactiveWidth > 0);

  const mid = getThumbGapMetrics(200, 50);
  assert.equal(mid.thumbLeft, 98);
  assert.equal(mid.activeWidth, 93.5);
  assert.equal(mid.inactiveLeft, 106.5);
  assert.equal(mid.inactiveWidth, 93.5);

  const end = getThumbGapMetrics(200, 100);
  assert.equal(end.thumbLeft, 196);
  assert.equal(end.inactiveWidth, 0);
  assert.ok(end.activeWidth > 180 && end.activeWidth < 200);
});

test("stepSeekProgress animates jumps with expressive spring inertia and settles cleanly", () => {
  let state = { position: 10, velocity: 0 };
  let peak = 10;
  let settledAt = -1;

  for (let i = 0; i < 90; i++) {
    const res = stepSeekProgress(state, 70, 1 / 60, "jump");
    state = res.state;
    if (state.position > peak) peak = state.position;
    if (res.settled) {
      settledAt = i;
      break;
    }
  }

  assert.ok(
    peak > 70 && peak <= 74,
    `expected slight spring overshoot, got ${peak}`
  );
  assert.ok(
    settledAt > 5 && settledAt < 60,
    `expected natural settle window, got ${settledAt}`
  );
  assert.equal(state.position, 70);
  assert.equal(state.velocity, 0);
});

test("stepSeekProgress tracks cursor faster in scrub mode and clamps boundaries at 0% and 100%", () => {
  let scrubState = { position: 20, velocity: 0 };
  const afterFiveFrames = (() => {
    for (let i = 0; i < 5; i++) {
      scrubState = stepSeekProgress(scrubState, 60, 1 / 60, "scrub").state;
    }
    return scrubState.position;
  })();

  let jumpState = { position: 20, velocity: 0 };
  for (let i = 0; i < 5; i++) {
    jumpState = stepSeekProgress(jumpState, 60, 1 / 60, "jump").state;
  }
  assert.ok(afterFiveFrames > jumpState.position);

  let upper = { position: 85, velocity: 0 };
  for (let i = 0; i < 60; i++) {
    const res = stepSeekProgress(upper, 140, 1 / 60, "jump");
    upper = res.state;
    assert.ok(upper.position >= 0 && upper.position <= 100);
  }
  assert.equal(upper.position, 100);
  assert.equal(upper.velocity, 0);

  let lower = { position: 15, velocity: 0 };
  for (let i = 0; i < 60; i++) {
    const res = stepSeekProgress(lower, -25, 1 / 60, "jump");
    lower = res.state;
    assert.ok(lower.position >= 0 && lower.position <= 100);
  }
  assert.equal(lower.position, 0);
  assert.equal(lower.velocity, 0);
});

test("stepSeekProgress handles zero dt and non-finite inputs safely", () => {
  const unresolved = stepSeekProgress(
    { position: 10, velocity: 0 },
    50,
    0,
    "jump"
  );
  assert.equal(unresolved.settled, false);
  assert.equal(unresolved.state.position, 10);

  const invalid = stepSeekProgress(
    { position: Number.NaN, velocity: Number.POSITIVE_INFINITY },
    Number.NaN,
    Number.NaN,
    "track"
  );
  assert.equal(invalid.state.position, 0);
  assert.equal(invalid.state.velocity, 0);
  assert.equal(invalid.settled, true);
});

test("getSeekPhaseOffset returns positive bounded phase impulse proportional to seek speed", () => {
  assert.equal(getSeekPhaseOffset(0, 1 / 60), 0);
  assert.equal(getSeekPhaseOffset(100, 0), 0);
  assert.equal(getSeekPhaseOffset(Number.NaN, 1 / 60), 0);

  const forward = getSeekPhaseOffset(80, 1 / 60);
  const backward = getSeekPhaseOffset(-80, 1 / 60);
  assert.ok(forward > 0 && backward > 0);
  assert.equal(forward, backward);

  // Extremely large speed is clamped safely.
  const huge = getSeekPhaseOffset(50000, 1 / 60);
  assert.ok(huge <= Math.PI * 0.8 * (1 / 60) + 1e-9);
});

test("shouldAnimateWave stays flat when short, uses hysteresis, and stops when paused", () => {
  assert.equal(shouldAnimateWave(0, true, false), 0);
  assert.equal(shouldAnimateWave(MIN_WAVE_START_WIDTH - 1, true, false), 0);
  assert.equal(shouldAnimateWave(MIN_WAVE_START_WIDTH, true, false), 1);

  // Hysteresis band keeps an active wave running above MIN_WAVE_STOP_WIDTH, then drops cleanly below it.
  assert.equal(shouldAnimateWave(MIN_WAVE_STOP_WIDTH + 1, true, true), 1);
  assert.equal(shouldAnimateWave(MIN_WAVE_STOP_WIDTH - 1, true, true), 0);

  // Always stops when paused regardless of width.
  assert.equal(shouldAnimateWave(200, false, true), 0);
  assert.equal(shouldAnimateWave(Number.NaN, true, true), 0);
});

test("getWaveWidthFactor tapers amplitude smoothly to zero for narrow stubs", () => {
  assert.equal(getWaveWidthFactor(0), 0);
  assert.equal(getWaveWidthFactor(18), 0);
  const mid = getWaveWidthFactor(24);
  assert.ok(mid > 0 && mid < 1);
  assert.equal(getWaveWidthFactor(MIN_WAVE_STOP_WIDTH), 1);
  assert.equal(getWaveWidthFactor(200), 1);
});
