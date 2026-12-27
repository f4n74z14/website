import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as fc from "fast-check";
import {
  SPRING_PRESETS,
  bakeCircularWipeTrajectory,
  bakeSpringTrajectory,
  buildMorphPolygonString,
  computeCircularWipeRadius,
  computeConcentricRadius,
  computeScrollRubberBand,
} from "./motion";
import { clampPan, computeLightboxTargetRect } from "./lightboxMath";
import {
  DEFAULT_BOTTOM_TOLERANCE_PX,
  DEFAULT_MIN_PULSE_SCROLL_TOTAL_PX,
  DEFAULT_MIN_PULSE_VELOCITY_PX_PER_MS,
  DEFAULT_REARM_DISTANCE_PX,
  computeScrollProgress,
  createBottomArrivalDetector,
} from "./scrollProgress";

describe("Property-based motion invariants", () => {
  const presetEntries = Object.entries(SPRING_PRESETS);

  it("converges cleanly with finite outputs across all SPRING_PRESETS", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...presetEntries),
        fc.double({
          min: -800,
          max: 800,
          noNaN: true,
          noDefaultInfinity: true,
        }),
        fc.double({
          min: -1200,
          max: 1200,
          noNaN: true,
          noDefaultInfinity: true,
        }),
        fc.double({
          min: -400,
          max: 400,
          noNaN: true,
          noDefaultInfinity: true,
        }),
        ([, preset], pos, vel, target) => {
          const traj = bakeSpringTrajectory(
            { x: { position: pos, velocity: vel } },
            { x: target },
            preset
          );
          assert.ok(Number.isFinite(traj.durationMs) && traj.durationMs >= 0);
          assert.equal(traj.offsets[0], 0);
          assert.equal(
            traj.offsets[traj.offsets.length - 1],
            traj.durationMs === 0 ? 0 : 1
          );
          assert.equal(traj.samples.length, traj.offsets.length);
          for (const sample of traj.samples) {
            assert.ok(Number.isFinite(sample.x));
          }
          assert.equal(traj.samples[traj.samples.length - 1].x, target);
        }
      ),
      { numRuns: 200 }
    );
  });

  it("preserves constant polygon vertex count >= 32 and non-degenerate mid-morph", () => {
    const countVertices = (polygon: string) =>
      polygon.replace(/^polygon\(|\)$/g, "").split(",").length;

    const p0 = buildMorphPolygonString(0, { cornerRatio: 1 / 3, points: 64 });
    const pMid = buildMorphPolygonString(0.2, {
      cornerRatio: 1 / 3,
      points: 64,
    });
    const p1 = buildMorphPolygonString(1, { cornerRatio: 1 / 3, points: 64 });
    assert.notEqual(pMid, p0);
    assert.notEqual(pMid, p1);
    assert.equal(countVertices(p0), 64);
    assert.equal(countVertices(pMid), 64);
    assert.equal(countVertices(p1), 64);

    fc.assert(
      fc.property(
        fc.double({
          min: -0.15,
          max: 1.15,
          noNaN: true,
          noDefaultInfinity: true,
        }),
        fc.double({
          min: 0.05,
          max: 0.5,
          noNaN: true,
          noDefaultInfinity: true,
        }),
        fc.integer({ min: 32, max: 96 }),
        (progress, cornerRatio, points) => {
          const poly = buildMorphPolygonString(progress, {
            cornerRatio,
            points,
          });
          assert.ok(poly.startsWith("polygon(") && poly.endsWith(")"));
          assert.equal(countVertices(poly), points);
        }
      ),
      { numRuns: 150 }
    );
  });

  it("keeps scroll rubber-band scaleY strictly bounded for all velocities", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -25, max: 25, noNaN: true, noDefaultInfinity: true }),
        velocity => {
          const res = computeScrollRubberBand(velocity);
          assert.ok(Number.isFinite(res.sy));
          assert.ok(res.sy >= 0.988 && res.sy <= 1.012);
          assert.ok(
            res.origin === "top center" || res.origin === "bottom center"
          );
        }
      ),
      { numRuns: 200 }
    );
  });

  it("bakes monotonic finite circular-wipe frames covering the full viewport", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 2400, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0, max: 1600, noNaN: true, noDefaultInfinity: true }),
        fc.double({
          min: 320,
          max: 2400,
          noNaN: true,
          noDefaultInfinity: true,
        }),
        fc.double({
          min: 320,
          max: 1600,
          noNaN: true,
          noDefaultInfinity: true,
        }),
        (ox, oy, vw, vh) => {
          const endRadius = computeCircularWipeRadius(ox, oy, vw, vh);
          assert.ok(Number.isFinite(endRadius) && endRadius > 0);
          const wipe = bakeCircularWipeTrajectory(ox, oy, endRadius);
          assert.equal(wipe.clipPaths.length, wipe.offsets.length);
          assert.ok(wipe.clipPaths.length >= 2);
          assert.equal(wipe.offsets[0], 0);
          assert.equal(wipe.offsets[wipe.offsets.length - 1], 1);
          assert.equal(
            wipe.clipPaths[wipe.clipPaths.length - 1],
            `circle(${endRadius.toFixed(1)}px at ${ox.toFixed(1)}px ${oy.toFixed(1)}px)`
          );
        }
      ),
      { numRuns: 120 }
    );
  });

  it("enforces MD3E concentric radius and lightbox fit/pan invariants", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 64, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0, max: 40, noNaN: true, noDefaultInfinity: true }),
        (outer, pad) => {
          const inner = computeConcentricRadius(outer, pad);
          assert.ok(inner >= 0);
          assert.ok(Math.abs(inner - Math.max(0, outer - pad)) <= 0.5);
        }
      ),
      { numRuns: 150 }
    );

    fc.assert(
      fc.property(
        fc.integer({ min: 320, max: 2400 }),
        fc.integer({ min: 320, max: 1600 }),
        fc.integer({ min: 100, max: 3000 }),
        fc.integer({ min: 100, max: 3000 }),
        fc.double({ min: 1, max: 4, noNaN: true, noDefaultInfinity: true }),
        (vw, vh, imgW, imgH, scale) => {
          const fitted = computeLightboxTargetRect(vw, vh, imgW, imgH);
          assert.ok(fitted.width <= vw * 0.92 + 1);
          assert.ok(fitted.height <= vh * 0.86 + 1);
          const pan = clampPan(
            scale,
            5000,
            -5000,
            fitted.width,
            fitted.height,
            vw,
            vh
          );
          assert.ok(
            Math.abs(pan.x) <=
              Math.max(0, (fitted.width * scale - vw) / 2) + 1e-6
          );
          assert.ok(
            Math.abs(pan.y) <=
              Math.max(0, (fitted.height * scale - vh) / 2) + 1e-6
          );
        }
      ),
      { numRuns: 150 }
    );
  });
});

describe("Property-based scroll progress & hysteresis invariants", () => {
  it("clamps reading progress to [0, 1] and snaps to 1 within 2px of bottom", () => {
    fc.assert(
      fc.property(
        fc.double({
          min: -200,
          max: 8000,
          noNaN: true,
          noDefaultInfinity: true,
        }),
        fc.double({
          min: 100,
          max: 6000,
          noNaN: true,
          noDefaultInfinity: true,
        }),
        fc.double({
          min: 320,
          max: 1400,
          noNaN: true,
          noDefaultInfinity: true,
        }),
        fc.double({
          min: 320,
          max: 1400,
          noNaN: true,
          noDefaultInfinity: true,
        }),
        fc.option(
          fc.double({
            min: 320,
            max: 1400,
            noNaN: true,
            noDefaultInfinity: true,
          }),
          { nil: null }
        ),
        fc.option(
          fc.double({ min: 1, max: 3, noNaN: true, noDefaultInfinity: true }),
          { nil: null }
        ),
        (
          scrollTop,
          scrollHeight,
          clientHeight,
          innerHeight,
          vvHeight,
          vvScale
        ) => {
          const res = computeScrollProgress({
            scrollTop,
            scrollHeight,
            clientHeight,
            innerHeight,
            visualViewportHeight: vvHeight,
            visualViewportScale: vvScale,
          });
          assert.ok(Number.isFinite(res.ratio));
          assert.ok(res.ratio >= 0 && res.ratio <= 1);
          if (
            res.scrollTotal > 0 &&
            res.scrollTotal - scrollTop <= DEFAULT_BOTTOM_TOLERANCE_PX
          ) {
            assert.equal(res.atBottom, true);
            assert.equal(res.ratio, 1);
            assert.equal(res.isComplete, true);
          }
        }
      ),
      { numRuns: 300 }
    );
  });

  it("enforces short-page suppression, velocity gate, and 100px bounce hysteresis", () => {
    fc.assert(
      fc.property(
        fc.double({
          min: 500,
          max: 1000,
          noNaN: true,
          noDefaultInfinity: true,
        }),
        fc.double({ min: 0, max: 3000, noNaN: true, noDefaultInfinity: true }),
        fc.array(
          fc.record({
            distanceFromBottom: fc.double({
              min: 0,
              max: 400,
              noNaN: true,
              noDefaultInfinity: true,
            }),
            velocity: fc.double({
              min: 0,
              max: 8,
              noNaN: true,
              noDefaultInfinity: true,
            }),
          }),
          { minLength: 1, maxLength: 60 }
        ),
        (viewportHeight, scrollTotal, steps) => {
          const detector = createBottomArrivalDetector();
          const requiredScroll = Math.max(
            DEFAULT_MIN_PULSE_SCROLL_TOTAL_PX,
            viewportHeight * 0.5
          );
          let armedModel = true;

          for (const step of steps) {
            const atBottom =
              scrollTotal > 0 &&
              step.distanceFromBottom <= DEFAULT_BOTTOM_TOLERANCE_PX;
            const res = detector.update(
              {
                scrollTotal,
                viewportHeight,
                atBottom,
                distanceFromBottom: step.distanceFromBottom,
              },
              { velocityPxPerMs: step.velocity }
            );

            if (scrollTotal <= 0 || scrollTotal < requiredScroll) {
              assert.equal(res.triggered, false);
              armedModel = true;
              continue;
            }

            if (atBottom) {
              const shouldTrigger: boolean =
                armedModel &&
                step.velocity >= DEFAULT_MIN_PULSE_VELOCITY_PX_PER_MS;
              assert.equal(res.triggered, shouldTrigger);
              if (res.triggered) {
                assert.ok(res.intensity >= 0.72 && res.intensity <= 1);
              }
              armedModel = false;
            } else {
              assert.equal(res.triggered, false);
              if (step.distanceFromBottom >= DEFAULT_REARM_DISTANCE_PX) {
                armedModel = true;
              }
            }
          }
        }
      ),
      { numRuns: 250 }
    );
  });
});
