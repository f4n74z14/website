import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_BOTTOM_TOLERANCE_PX,
  DEFAULT_MIN_PULSE_SCROLL_TOTAL_PX,
  DEFAULT_MIN_PULSE_VELOCITY_PX_PER_MS,
  DEFAULT_MIN_PULSE_VIEWPORT_RATIO,
  DEFAULT_REARM_DISTANCE_PX,
  DEFAULT_VELOCITY_WINDOW_MS,
  computePulseIntensity,
  computeScrollProgress,
  createBottomArrivalDetector,
  createManualScrollGate,
  createScrollVelocityTracker,
} from "./scrollProgress";
import { ContractError } from "./contract";

test("computeScrollProgress completes when mobile browser hides panel and expands innerHeight", () => {
  const result = computeScrollProgress({
    scrollTop: 2220,
    scrollHeight: 3000,
    clientHeight: 700,
    innerHeight: 780,
    visualViewportHeight: 780,
    visualViewportScale: 1,
  });

  assert.equal(result.viewportHeight, 780);
  assert.equal(result.scrollTotal, 2220);
  assert.equal(result.atBottom, true);
  assert.equal(result.isComplete, true);
  assert.equal(result.ratio, 1);
});

test("computeScrollProgress snaps to 1 within 2px bottom threshold using visualViewport height", () => {
  const atTwoPx = computeScrollProgress({
    scrollTop: 1998,
    scrollHeight: 2800,
    clientHeight: 720,
    innerHeight: 720,
    visualViewportHeight: 800,
    visualViewportScale: 1,
  });

  assert.equal(DEFAULT_BOTTOM_TOLERANCE_PX, 2);
  assert.equal(atTwoPx.viewportHeight, 800);
  assert.equal(atTwoPx.scrollTotal, 2000);
  assert.equal(atTwoPx.distanceFromBottom, 2);
  assert.equal(atTwoPx.atBottom, true);
  assert.equal(atTwoPx.isComplete, true);
  assert.equal(atTwoPx.ratio, 1);

  const atThreePx = computeScrollProgress({
    scrollTop: 1997,
    scrollHeight: 2800,
    clientHeight: 720,
    innerHeight: 720,
    visualViewportHeight: 800,
    visualViewportScale: 1,
  });
  assert.equal(atThreePx.distanceFromBottom, 3);
  assert.equal(atThreePx.atBottom, false);
});

test("computeScrollProgress ignores shrunk visualViewport height during pinch zoom", () => {
  const result = computeScrollProgress({
    scrollTop: 600,
    scrollHeight: 2000,
    clientHeight: 800,
    innerHeight: 800,
    visualViewportHeight: 400,
    visualViewportScale: 2,
  });

  assert.equal(result.viewportHeight, 800);
  assert.equal(result.scrollTotal, 1200);
  assert.equal(result.ratio, 0.5);
  assert.equal(result.atBottom, false);
});

test("computeScrollProgress clamps overscroll bounce and handles non-scrollable pages", () => {
  const topBounce = computeScrollProgress({
    scrollTop: -48,
    scrollHeight: 2400,
    clientHeight: 800,
    innerHeight: 800,
  });
  assert.equal(topBounce.ratio, 0);
  assert.equal(topBounce.isActive, false);
  assert.equal(topBounce.atBottom, false);

  const bottomBounce = computeScrollProgress({
    scrollTop: 1650,
    scrollHeight: 2400,
    clientHeight: 800,
    innerHeight: 800,
  });
  assert.equal(bottomBounce.ratio, 1);
  assert.equal(bottomBounce.atBottom, true);
  assert.equal(bottomBounce.isComplete, true);

  const shortPage = computeScrollProgress({
    scrollTop: 0,
    scrollHeight: 600,
    clientHeight: 800,
    innerHeight: 800,
  });
  assert.equal(shortPage.scrollTotal, 0);
  assert.equal(shortPage.ratio, 0);
  assert.equal(shortPage.atBottom, false);
  assert.equal(shortPage.isComplete, false);
});

test("createScrollVelocityTracker keeps 120ms peak during touch deceleration and resets on reverse or idle", () => {
  assert.equal(DEFAULT_VELOCITY_WINDOW_MS, 120);
  const tracker = createScrollVelocityTracker();

  assert.equal(tracker.record(500, 1000), 0);
  // 2.5 px/ms downward flick across two 16ms frames
  assert.equal(tracker.record(540, 1016), 2.5);
  assert.equal(tracker.record(580, 1032), 2.5);

  // Natural deceleration right before impact still retains 2.5 px/ms within 120ms window
  tracker.record(586, 1064);
  assert.ok(tracker.getPeak(1100) >= 2.5);

  // Sub-4ms duplicate timestamp does not create division spike
  tracker.record(620, 1065);
  assert.ok(tracker.getPeak(1065) < 3);

  // Once 120ms window expires, old peak drops
  assert.equal(tracker.getPeak(1200), 0);

  // Reversing upward clears downward momentum immediately
  tracker.record(600, 1400);
  tracker.record(648, 1416);
  assert.ok(tracker.getPeak(1416) >= 2.4);
  tracker.record(620, 1432);
  assert.equal(tracker.getPeak(1432), 0);
});

test("createBottomArrivalDetector gates on 2.4 px/ms velocity, sufficient page length, and 100px hysteresis", () => {
  assert.equal(DEFAULT_REARM_DISTANCE_PX, 100);
  assert.equal(DEFAULT_MIN_PULSE_VELOCITY_PX_PER_MS, 2.4);
  assert.equal(DEFAULT_MIN_PULSE_SCROLL_TOTAL_PX, 420);
  assert.equal(DEFAULT_MIN_PULSE_VIEWPORT_RATIO, 0.5);

  const detector = createBottomArrivalDetector();

  // Short non-scrollable or insufficiently tall pages never trigger even at high speed
  assert.deepEqual(
    detector.update(
      {
        scrollTotal: 0,
        viewportHeight: 900,
        atBottom: false,
        distanceFromBottom: 0,
      },
      { velocityPxPerMs: 5 }
    ),
    { triggered: false, intensity: 0 }
  );
  assert.deepEqual(
    detector.update(
      {
        scrollTotal: 320,
        viewportHeight: 800,
        atBottom: true,
        distanceFromBottom: 0,
      },
      { velocityPxPerMs: 5 }
    ),
    { triggered: false, intensity: 0 }
  );
  assert.deepEqual(
    detector.update(
      {
        scrollTotal: 430,
        viewportHeight: 900,
        atBottom: true,
        distanceFromBottom: 0,
      },
      { velocityPxPerMs: 5 }
    ),
    { triggered: false, intensity: 0 }
  );

  // Moderate scroll (< 2.4 px/ms) arrives quietly without pulsing and latches
  assert.deepEqual(
    detector.update(
      {
        scrollTotal: 1000,
        viewportHeight: 900,
        atBottom: true,
        distanceFromBottom: 0,
      },
      { velocityPxPerMs: 1.8 }
    ),
    { triggered: false, intensity: 0 }
  );

  // Small bounce (< 100px) does not re-arm even if velocity is high
  assert.deepEqual(
    detector.update(
      {
        scrollTotal: 1000,
        viewportHeight: 900,
        atBottom: false,
        distanceFromBottom: 80,
      },
      { velocityPxPerMs: 3.5 }
    ),
    { triggered: false, intensity: 0 }
  );
  assert.deepEqual(
    detector.update(
      {
        scrollTotal: 1000,
        viewportHeight: 900,
        atBottom: true,
        distanceFromBottom: 0,
      },
      { velocityPxPerMs: 3.5 }
    ),
    { triggered: false, intensity: 0 }
  );

  // Scrolling up >= 100px re-arms detector; fast downward hit (>= 2.4 px/ms) triggers with scaled intensity
  detector.update({
    scrollTotal: 1000,
    viewportHeight: 900,
    atBottom: false,
    distanceFromBottom: 100,
  });
  const fastHit = detector.update(
    {
      scrollTotal: 1000,
      viewportHeight: 900,
      atBottom: true,
      distanceFromBottom: 0,
    },
    { velocityPxPerMs: 3.4 }
  );
  assert.equal(fastHit.triggered, true);
  assert.ok(fastHit.intensity > 0.72 && fastHit.intensity < 1);
  assert.equal(computePulseIntensity(5.2), 1);

  // Overscroll bounce after firing stays latched
  assert.deepEqual(
    detector.update(
      {
        scrollTotal: 1000,
        viewportHeight: 900,
        atBottom: false,
        distanceFromBottom: 40,
      },
      { velocityPxPerMs: 4 }
    ),
    { triggered: false, intensity: 0 }
  );
  assert.deepEqual(
    detector.update(
      {
        scrollTotal: 1000,
        viewportHeight: 900,
        atBottom: true,
        distanceFromBottom: 0,
      },
      { velocityPxPerMs: 4 }
    ),
    { triggered: false, intensity: 0 }
  );

  // Prime-only latches initial bottom load without firing
  detector.reset();
  assert.deepEqual(
    detector.update(
      {
        scrollTotal: 1000,
        viewportHeight: 900,
        atBottom: true,
        distanceFromBottom: 0,
      },
      { primeOnly: true, velocityPxPerMs: 5 }
    ),
    { triggered: false, intensity: 0 }
  );
});

test("createManualScrollGate allows only recent manual scrolls and suppresses footnote/hash jumps", () => {
  const gate = createManualScrollGate({ manualWindowMs: 1200 });

  assert.equal(gate.isManualAllowed(1000), false);
  gate.recordManualIntent(1000);
  assert.equal(gate.isManualAllowed(1500), true);
  assert.equal(gate.isManualAllowed(2200), true);
  assert.equal(gate.isManualAllowed(2201), false);

  gate.recordManualIntent(3000);
  gate.suppress(3100, 900);
  assert.equal(gate.isSuppressed(3500), true);
  assert.equal(gate.isManualAllowed(3500), false);
  assert.equal(gate.isSuppressed(4000), false);
  assert.equal(gate.isManualAllowed(4000), false);

  gate.suppress(5000, 900);
  gate.recordManualIntent(5100);
  assert.equal(gate.isSuppressed(5150), false);
  assert.equal(gate.isManualAllowed(5150), true);
});

test("regression: footnote/hash jump primes bottom latch without triggering wave even after recent manual flick", () => {
  const gate = createManualScrollGate({ manualWindowMs: 1400 });
  const tracker = createScrollVelocityTracker();
  const detector = createBottomArrivalDetector();

  // User flicked downward manually, then clicked a footnote link that jumps to the bottom.
  gate.recordManualIntent(1000);
  tracker.record(200, 1000);
  tracker.record(500, 1032);
  gate.suppress(1050, 1000);
  tracker.reset();

  const allowManual = gate.isManualAllowed(1060);
  assert.equal(allowManual, false);
  const jumpResult = detector.update(
    {
      scrollTotal: 2000,
      viewportHeight: 900,
      atBottom: true,
      distanceFromBottom: 0,
    },
    {
      primeOnly: !allowManual,
      velocityPxPerMs: allowManual ? tracker.getPeak(1060) : 0,
    }
  );
  assert.deepEqual(jumpResult, { triggered: false, intensity: 0 });

  assert.throws(
    () =>
      computeScrollProgress({
        scrollTop: 0,
        scrollHeight: 1000,
        clientHeight: 500,
        innerHeight: 500,
        activeRatio: 0.9,
        completeRatio: 0.2,
      }),
    ContractError
  );
  assert.throws(() => computePulseIntensity(3, 0), ContractError);
  assert.throws(
    () => createScrollVelocityTracker({ windowMs: 0 }),
    ContractError
  );
  assert.throws(
    () => createBottomArrivalDetector({ rearmDistancePx: -10 }),
    ContractError
  );
  assert.throws(
    () => createManualScrollGate({ manualWindowMs: -5 }),
    ContractError
  );
});
