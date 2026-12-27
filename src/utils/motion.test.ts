import assert from "node:assert/strict";
import test from "node:test";
import {
  SPRING_PRESETS,
  bakeCircularWipeTrajectory,
  bakeCloseTrajectory,
  bakeShapeMorphTrajectory,
  bakeSpringTrajectory,
  buildMorphPolygonString,
  computeCircularWipeRadius,
  computeConcentricRadius,
  computeCookie8RadiusAtAngle,
  computeCriticalDamping,
  computeDampingRatio,
  computeFlipDelta,
  computeMagneticPull,
  computeRoundedRectRadiusAtAngle,
  computeScrollRubberBand,
  computeSqueezeTargets,
  formatGpuTransform,
  getSpringTolerance,
  isSpringSettled,
  parseCssDurationMs,
  parseMatrixTransform,
  parseScaleValue,
  rubberBand,
  shouldDismissGesture,
  stepSpring,
} from "./motion";
import { ContractError } from "./contract";

test("stepSpring converges cleanly toward target and settles", () => {
  let state = { position: 0, velocity: 0 };
  for (let i = 0; i < 120; i++) {
    state = stepSpring(state, 100, SPRING_PRESETS.spatialFast, 1 / 60);
  }
  assert.ok(Math.abs(state.position - 100) < 0.1);
  assert.equal(isSpringSettled(state, 100, 0.2, 0.5), true);
});

test("getSpringTolerance prevents premature snapping on scale and opacity springs", () => {
  const scaleTol = getSpringTolerance("sx");
  const pressTol = getSpringTolerance("s");
  const opacityTol = getSpringTolerance("o");
  const pixelTol = getSpringTolerance("y");

  assert.ok(scaleTol.pos <= 0.002);
  assert.equal(pressTol.pos, scaleTol.pos);
  assert.equal(opacityTol.pos, scaleTol.pos);
  assert.equal(pixelTol.pos, 0.05);

  // Press scale starts at 0.955 -> 1.0 (delta 0.045), which must NOT be treated as settled.
  assert.equal(
    isSpringSettled(
      { position: 0.955, velocity: 0 },
      1,
      pressTol.pos,
      pressTol.vel
    ),
    false
  );
  // Slight scale overshoot near peak must keep animating smoothly back to 1.0.
  assert.equal(
    isSpringSettled(
      { position: 1.004, velocity: 0.01 },
      1,
      scaleTol.pos,
      scaleTol.vel
    ),
    false
  );
});

test("stepSpring clamps large dt spikes to prevent instability", () => {
  const start = { position: 0, velocity: 0 };
  const large = stepSpring(start, 1, SPRING_PRESETS.press, 5);
  const capped = stepSpring(start, 1, SPRING_PRESETS.press, 0.05);
  assert.equal(Number.isFinite(large.position), true);
  assert.ok(Math.abs(large.position - capped.position) < 1e-6);
  assert.ok(Math.abs(large.velocity - capped.velocity) < 1e-6);
});

test("effects springs are critically damped with zero overshoot while spatial springs overshoot", () => {
  assert.ok(
    Math.abs(
      SPRING_PRESETS.effectsFast.damping -
        computeCriticalDamping(SPRING_PRESETS.effectsFast.stiffness)
    ) < 1e-6
  );

  for (const preset of [
    SPRING_PRESETS.effectsFast,
    SPRING_PRESETS.effectsDefault,
  ]) {
    const enter = bakeSpringTrajectory({ o: 0 }, { o: 1 }, preset);
    const exit = bakeSpringTrajectory({ o: 1 }, { o: 0 }, preset);
    assert.ok(enter.durationMs > 100 && enter.durationMs < 500);
    for (let i = 1; i < enter.samples.length; i++) {
      assert.ok(enter.samples[i].o >= enter.samples[i - 1].o - 1e-9);
      assert.ok(enter.samples[i].o <= 1.0001);
    }
    for (let i = 1; i < exit.samples.length; i++) {
      assert.ok(exit.samples[i].o <= exit.samples[i - 1].o + 1e-9);
      assert.ok(exit.samples[i].o >= -0.0001);
    }
  }

  const spatial = bakeSpringTrajectory(
    { sx: 0.88 },
    { sx: 1 },
    SPRING_PRESETS.spatialFast
  );
  assert.ok(Math.max(...spatial.samples.map(s => s.sx)) > 1.001);
});

test("bakeSpringTrajectory samples 120Hz trajectory with overshoot and settles at target", () => {
  const baked = bakeSpringTrajectory(
    { s: 0.955 },
    { s: 1 },
    SPRING_PRESETS.press
  );
  assert.ok(baked.durationMs > 150 && baked.durationMs <= 1500);
  assert.equal(baked.offsets[0], 0);
  assert.equal(baked.offsets[baked.offsets.length - 1], 1);
  assert.equal(baked.samples[0].s, 0.955);
  assert.equal(baked.samples[baked.samples.length - 1].s, 1);

  for (let i = 1; i < baked.offsets.length; i++) {
    assert.ok(baked.offsets[i] > baked.offsets[i - 1]);
  }
  const peak = Math.max(...baked.samples.map(sample => sample.s));
  assert.ok(peak > 1.002, `expected spring overshoot, got peak ${peak}`);
});

test("bakeSpringTrajectory preserves initial velocity and short-circuits when settled", () => {
  const idle = bakeSpringTrajectory({ s: 1 }, { s: 1 }, SPRING_PRESETS.press);
  assert.equal(idle.durationMs, 0);
  assert.equal(idle.samples.length, 1);

  const withVel = bakeSpringTrajectory(
    { y: { position: 24, velocity: 650 } },
    { y: 0 },
    SPRING_PRESETS.sheet
  );
  const withoutVel = bakeSpringTrajectory(
    { y: { position: 24, velocity: 0 } },
    { y: 0 },
    SPRING_PRESETS.sheet
  );
  assert.ok(withVel.samples[1].y > withoutVel.samples[1].y);
  assert.equal(withVel.samples[withVel.samples.length - 1].y, 0);
});

test("bakeCloseTrajectory interpolates smoothly from live start state to target", () => {
  const baked = bakeCloseTrajectory(
    { x: 10, y: -4, sx: 0.95, sy: 0.95, o: 0.8 },
    { x: 0, y: 12, sx: 0.9, sy: 0.9, o: 0 },
    220
  );
  assert.equal(baked.durationMs, 220);
  assert.equal(baked.offsets[0], 0);
  assert.equal(baked.offsets[baked.offsets.length - 1], 1);
  assert.deepEqual(baked.samples[0], {
    x: 10,
    y: -4,
    sx: 0.95,
    sy: 0.95,
    o: 0.8,
  });
  assert.deepEqual(baked.samples[baked.samples.length - 1], {
    x: 0,
    y: 12,
    sx: 0.9,
    sy: 0.9,
    o: 0,
  });
});

test("parseMatrixTransform and parseScaleValue parse CSS compositor values safely", () => {
  assert.deepEqual(parseMatrixTransform("none"), { x: 0, y: 0, sx: 1, sy: 1 });
  assert.deepEqual(parseMatrixTransform("matrix(0.92, 0, 0, 0.95, 12.5, -8)"), {
    x: 12.5,
    y: -8,
    sx: 0.92,
    sy: 0.95,
  });
  assert.deepEqual(
    parseMatrixTransform(
      "matrix3d(0.9, 0, 0, 0, 0, 1.02, 0, 0, 0, 0, 1, 0, -14, 6, 0, 1)"
    ),
    { x: -14, y: 6, sx: 0.9, sy: 1.02 }
  );
  assert.deepEqual(parseMatrixTransform("invalid"), {
    x: 0,
    y: 0,
    sx: 1,
    sy: 1,
  });

  assert.equal(parseScaleValue("none"), 1);
  assert.equal(parseScaleValue("0.9632"), 0.9632);
  assert.equal(parseScaleValue("0.985 0.985"), 0.985);
  assert.equal(parseScaleValue(""), 1);
  assert.equal(
    formatGpuTransform(4, -8.5, 0.95, 1.01),
    "translate3d(4.00px, -8.50px, 0) scale3d(0.9500, 1.0100, 1)"
  );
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

test("computeCircularWipeRadius covers farthest viewport corner", () => {
  const radius = computeCircularWipeRadius(900, 32, 1000, 800);
  assert.ok(Math.abs(radius - Math.hypot(900, 768)) < 1e-6);
  assert.equal(computeCircularWipeRadius(0, 0, 0, 0), 0);
});

test("bakeCircularWipeTrajectory emits ~120Hz monotonic clip-path frames ending at endRadius", () => {
  const endRadius = computeCircularWipeRadius(900, 32, 1000, 800);
  const wipe = bakeCircularWipeTrajectory(900, 32, endRadius);
  assert.ok(wipe.durationMs >= 400 && wipe.durationMs <= 550);
  assert.equal(wipe.clipPaths.length, wipe.offsets.length);
  assert.ok(wipe.clipPaths.length >= 40);
  assert.equal(wipe.offsets[0], 0);
  assert.equal(wipe.offsets[wipe.offsets.length - 1], 1);
  assert.equal(wipe.clipPaths[0], "circle(0.0px at 900.0px 32.0px)");
  assert.equal(
    wipe.clipPaths[wipe.clipPaths.length - 1],
    `circle(${endRadius.toFixed(1)}px at 900.0px 32.0px)`
  );

  let prevRadius = -1;
  for (const frame of wipe.clipPaths) {
    const match = /^circle\(([0-9.]+)px at 900\.0px 32\.0px\)$/.exec(frame);
    assert.ok(match, `Unexpected clipPath frame: ${frame}`);
    const r = Number.parseFloat(match[1]);
    assert.ok(
      r >= prevRadius,
      `Expected non-decreasing radius: ${r} < ${prevRadius}`
    );
    prevRadius = r;
  }

  assert.throws(() => bakeCircularWipeTrajectory(Number.NaN, 0, 100));
  assert.throws(() => bakeCircularWipeTrajectory(0, 0, 0));
});

test("computeMagneticPull clamps pointer pull safely and applies resting lift", () => {
  const rect = { left: 100, top: 200, width: 60, height: 60 };
  assert.deepEqual(computeMagneticPull(130, 230, rect, 5, -2), { x: 0, y: -2 });
  assert.deepEqual(computeMagneticPull(200, 150, rect, 5, -2), { x: 5, y: -7 });
  assert.deepEqual(computeMagneticPull(100, 260, rect, 5, -2), { x: -5, y: 3 });
  assert.deepEqual(
    computeMagneticPull(100, 200, { left: 0, top: 0, width: 0, height: 0 }),
    {
      x: 0,
      y: 0,
    }
  );
});

test("shape morphing polygon preserves vertex count and Cookie_8 scalloped geometry", () => {
  assert.ok(Math.abs(computeRoundedRectRadiusAtAngle(0, 1 / 3) - 0.5) < 1e-6);
  const diagCorner = computeRoundedRectRadiusAtAngle(Math.PI / 4, 1 / 3);
  assert.ok(diagCorner > 0.5 && diagCorner < 0.6);
  assert.ok(
    computeCookie8RadiusAtAngle(0) > computeCookie8RadiusAtAngle(Math.PI / 8)
  );

  const defaultRest = buildMorphPolygonString(0);
  const defaultCookie = buildMorphPolygonString(1);
  assert.equal(defaultRest.split(",").length, 48);
  assert.equal(defaultCookie.split(",").length, 48);

  const rest = buildMorphPolygonString(0, { points: 64 });
  const cookie = buildMorphPolygonString(1, { points: 64 });
  assert.equal(rest.split(",").length, 64);
  assert.equal(cookie.split(",").length, 64);
  assert.notEqual(rest, cookie);

  const trajectory = bakeShapeMorphTrajectory(
    0,
    1,
    SPRING_PRESETS.spatialDefault,
    { points: 64 }
  );
  assert.ok(trajectory.durationMs > 200);
  assert.equal(trajectory.clipPaths.length, trajectory.offsets.length);
  assert.equal(trajectory.samples[trajectory.samples.length - 1], 1);
});

test("computeSqueezeTargets repels only immediate horizontal row neighbors within gap bound", () => {
  const rects = [
    { left: 0, top: 0, width: 60, height: 36 },
    { left: 68, top: 0, width: 60, height: 36 },
    { left: 136, top: 0, width: 60, height: 36 },
    { left: 204, top: 0, width: 60, height: 36 },
    { left: 0, top: 48, width: 60, height: 36 },
  ];
  assert.deepEqual(computeSqueezeTargets(rects, 1), [
    { x: -3, sx: 0.97 },
    { x: 0, sx: 1.05 },
    { x: 3, sx: 0.97 },
    { x: 0, sx: 1 },
    { x: 0, sx: 1 },
  ]);
});

test("computeScrollRubberBand clamps micro-elasticity and matches scroll direction origin", () => {
  assert.deepEqual(computeScrollRubberBand(0.4), {
    sy: 1,
    origin: "top center",
  });
  const down = computeScrollRubberBand(4.2);
  assert.equal(down.origin, "top center");
  assert.ok(down.sy > 1 && down.sy <= 1.012);
  const up = computeScrollRubberBand(-4.2);
  assert.equal(up.origin, "bottom center");
  assert.ok(up.sy < 1 && up.sy >= 0.988);
});

test("MD3E spring presets, concentric radius formula, and DbC contracts enforce domain invariants", () => {
  for (const key of [
    "spatialFast",
    "spatialDefault",
    "press",
    "sheet",
  ] as const) {
    const zeta = computeDampingRatio(SPRING_PRESETS[key]);
    assert.ok(zeta > 0 && zeta < 1);
  }
  for (const key of ["effectsFast", "effectsDefault"] as const) {
    assert.ok(Math.abs(computeDampingRatio(SPRING_PRESETS[key]) - 1) < 1e-6);
  }

  // Concentric MusicButton (16px, 4px -> 12px) and MusicPlayer (16px, 8px -> 8px)
  assert.equal(computeConcentricRadius(16, 4), 12);
  assert.equal(computeConcentricRadius(16, 8), 8);
  assert.equal(computeConcentricRadius(8, 12), 0);

  assert.throws(() => computeCriticalDamping(-1), ContractError);
  assert.throws(
    () =>
      stepSpring(
        { position: 0, velocity: 0 },
        1,
        { stiffness: 300, damping: 20, mass: 0 },
        0.016
      ),
    ContractError
  );
  assert.throws(
    () =>
      stepSpring({ position: 0, velocity: 0 }, 1, SPRING_PRESETS.press, -0.01),
    ContractError
  );
  assert.throws(() => rubberBand(10, 100, 0), ContractError);
  assert.throws(() => rubberBand(10, 100, 1.2), ContractError);
  assert.throws(
    () =>
      computeFlipDelta(
        { left: 0, top: 0, width: -10, height: 10 },
        { left: 0, top: 0, width: 10, height: 10 }
      ),
    ContractError
  );
  assert.throws(() => computeRoundedRectRadiusAtAngle(0, 0.8), ContractError);
  assert.throws(() => computeCookie8RadiusAtAngle(0, 0.1, 0.2), ContractError);
  assert.throws(() => buildMorphPolygonString(0, { points: 8 }), ContractError);
  assert.throws(
    () => computeScrollRubberBand(1, { minScale: 1.1, maxScale: 1.2 }),
    ContractError
  );
  assert.throws(() => computeConcentricRadius(-4, 4), ContractError);
});
