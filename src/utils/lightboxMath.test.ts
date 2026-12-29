import assert from "node:assert/strict";
import test from "node:test";
import {
  clampPan,
  computeFlipTransform,
  computeLightboxTargetRect,
  computeSwipeDismissState,
  formatZoomPercent,
  isRectInViewport,
  scaleCssPxLengths,
  shouldDismissSwipe,
  zoomAroundPoint,
} from "./lightboxMath";
import { ContractError } from "./contract";

test("computeLightboxTargetRect preserves aspect ratio and centers inside viewport", () => {
  const rect = computeLightboxTargetRect(1440, 900, 600, 400, 1200, 800);
  assert.ok(rect.width <= 1440 * 0.92 + 1);
  assert.ok(rect.height <= 900 * 0.86 + 1);
  assert.ok(Math.abs(rect.width / rect.height - 1.5) < 0.01);
  assert.equal(rect.left, (1440 - rect.width) / 2);
  assert.equal(rect.top, (900 - rect.height) / 2);
});

test("computeFlipTransform maps centered target rect directly onto source thumbnail", () => {
  const target = { left: 220, top: 100, width: 1000, height: 600 };
  const source = { left: 100, top: 250, width: 500, height: 300 };
  const delta = computeFlipTransform(source, target);

  assert.equal(delta.scale, 0.5);
  assert.equal(delta.x, 350 - 720);
  assert.equal(delta.y, 400 - 400);
});

test("clampPan keeps zoomed images inside viewport bounds and centers small ones", () => {
  const small = clampPan(1, 120, -80, 600, 400, 1000, 800);
  assert.deepEqual(small, { x: 0, y: 0 });

  const zoomed = clampPan(2, 999, -999, 800, 500, 1000, 800);
  assert.deepEqual(zoomed, { x: 300, y: -100 });
});

test("zoomAroundPoint keeps the hovered pixel fixed under the cursor", () => {
  const vw = 1200;
  const vh = 800;
  const baseW = 900;
  const baseH = 600;
  const cursorX = 800;
  const cursorY = 300;
  const start = { scale: 1, x: 0, y: 0 };

  const zoomed = zoomAroundPoint(
    start,
    2,
    cursorX,
    cursorY,
    baseW,
    baseH,
    vw,
    vh
  );
  assert.equal(zoomed.scale, 2);

  // Image local point before zoom must match screen position after zoom.
  const localBeforeX = cursorX - vw / 2 - start.x;
  const screenAfterX = vw / 2 + zoomed.x + localBeforeX * zoomed.scale;
  assert.ok(Math.abs(screenAfterX - cursorX) < 0.01);

  const reset = zoomAroundPoint(
    zoomed,
    0.5,
    cursorX,
    cursorY,
    baseW,
    baseH,
    vw,
    vh
  );
  assert.deepEqual(reset, { scale: 1, x: 0, y: 0 });
});

test("swipe dismiss helpers scale smoothly and respect distance or velocity thresholds", () => {
  const rest = computeSwipeDismissState(0);
  assert.equal(rest.scale, 1);
  assert.equal(rest.backdropOpacity, 1);

  const pulled = computeSwipeDismissState(160);
  assert.ok(pulled.scale < 1 && pulled.scale > 0.85);
  assert.ok(pulled.backdropOpacity < 1 && pulled.backdropOpacity > 0.4);

  assert.equal(shouldDismissSwipe(40, 0.1), false);
  assert.equal(shouldDismissSwipe(100, 0.0), true);
  assert.equal(shouldDismissSwipe(20, 0.6), true);
});

test("isRectInViewport and formatZoomPercent handle edge cases", () => {
  assert.equal(
    isRectInViewport({ left: 0, top: 100, width: 200, height: 200 }, 1000, 800),
    true
  );
  assert.equal(
    isRectInViewport(
      { left: 0, top: -300, width: 200, height: 200 },
      1000,
      800
    ),
    false
  );
  assert.equal(formatZoomPercent(1), "100%");
  assert.equal(formatZoomPercent(2.5), "250%");

  assert.throws(
    () => computeLightboxTargetRect(Number.NaN, 800, 400, 300),
    ContractError
  );
  assert.throws(
    () => computeLightboxTargetRect(1000, 800, 400, 300, 0, 0, 1.2, 0.8),
    ContractError
  );
  assert.throws(() => clampPan(0, 0, 0, 100, 100, 500, 500), ContractError);
  assert.throws(
    () =>
      zoomAroundPoint(
        { scale: 1, x: 0, y: 0 },
        2,
        100,
        100,
        400,
        300,
        800,
        600,
        4,
        2
      ),
    ContractError
  );
  assert.throws(() => computeSwipeDismissState(Infinity), ContractError);
  assert.throws(() => formatZoomPercent(0), ContractError);
});

test("scaleCssPxLengths compensates shadow and drop-shadow lengths for FLIP scale", () => {
  assert.equal(scaleCssPxLengths("none", 0.5), "none");
  assert.equal(scaleCssPxLengths("", 0.5), "");
  assert.equal(
    scaleCssPxLengths("rgba(46, 52, 64, 0.14) 0px 6px 16px 0px", 1),
    "rgba(46, 52, 64, 0.14) 0px 6px 16px 0px"
  );
  assert.equal(
    scaleCssPxLengths(
      "rgba(46, 52, 64, 0.14) 0px 6px 16px 0px, rgba(46, 52, 64, 0.08) 0px 2px 4px 0px",
      0.5
    ),
    "rgba(46, 52, 64, 0.14) 0px 12px 32px 0px, rgba(46, 52, 64, 0.08) 0px 4px 8px 0px"
  );
  assert.equal(
    scaleCssPxLengths(
      "brightness(1) saturate(0.82) contrast(0.95) drop-shadow(rgba(46, 52, 64, 0.14) 0px 6px 16px) drop-shadow(rgba(46, 52, 64, 0.08) 0px 2px 4px)",
      0.5
    ),
    "brightness(1) saturate(0.82) contrast(0.95) drop-shadow(rgba(46, 52, 64, 0.14) 0px 12px 32px) drop-shadow(rgba(46, 52, 64, 0.08) 0px 4px 8px)"
  );
  assert.throws(() => scaleCssPxLengths("0px 4px 8px black", 0), ContractError);
  assert.throws(
    () => scaleCssPxLengths("0px 4px 8px black", -1),
    ContractError
  );
  assert.throws(
    () => scaleCssPxLengths("0px 4px 8px black", Number.NaN),
    ContractError
  );
  // Clamps very small positive scales so blur radii stay bounded.
  assert.equal(
    scaleCssPxLengths("0px 1px 2px black", 0.001),
    "0px 20px 40px black"
  );
});
