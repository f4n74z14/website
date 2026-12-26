import {
  asMilliseconds,
  asPixels,
  asScrollVelocity,
  clampNormalizedProgress,
  type Milliseconds,
  type NormalizedProgress,
  type Pixels,
  type ScrollVelocity,
} from "./branded";
import { ensures, isFiniteNumber } from "./contract";

export type ScrollProgressInput = {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  innerHeight: number;
  visualViewportHeight?: number | null;
  visualViewportScale?: number | null;
  bottomTolerancePx?: number;
  completeRatio?: number;
  activeRatio?: number;
};

export type ScrollProgressResult = {
  ratio: NormalizedProgress;
  isActive: boolean;
  isComplete: boolean;
  atBottom: boolean;
  scrollTop: Pixels;
  scrollHeight: Pixels;
  viewportHeight: Pixels;
  scrollTotal: Pixels;
  distanceFromBottom: Pixels;
};

export type ScrollVelocityTrackerOptions = {
  windowMs?: number;
  minSampleDtMs?: number;
  maxSampleGapMs?: number;
};

export type BottomArrivalDetectorOptions = {
  rearmDistancePx?: number;
  minVelocityPxPerMs?: number;
  minScrollDistancePx?: number;
  minViewportRatio?: number;
};

export type BottomArrivalResult = {
  triggered: boolean;
  intensity: NormalizedProgress;
};

export const DEFAULT_BOTTOM_TOLERANCE_PX: Pixels = asPixels(2);
export const DEFAULT_REARM_DISTANCE_PX: Pixels = asPixels(100);
export const DEFAULT_MIN_PULSE_VELOCITY_PX_PER_MS: ScrollVelocity =
  asScrollVelocity(2.4);
export const DEFAULT_MIN_PULSE_SCROLL_TOTAL_PX: Pixels = asPixels(420);
export const DEFAULT_MIN_PULSE_VIEWPORT_RATIO = 0.5;
export const DEFAULT_VELOCITY_WINDOW_MS: Milliseconds = asMilliseconds(120);

const DEFAULT_COMPLETE_RATIO = 0.992;
const DEFAULT_ACTIVE_RATIO = 0.004;
const PINCH_ZOOM_SCALE_THRESHOLD = 1.05;
const DEFAULT_MIN_SAMPLE_DT_MS = 4;
const DEFAULT_MAX_SAMPLE_GAP_MS = 250;
const MIN_PULSE_INTENSITY = 0.72;
const MAX_PULSE_VELOCITY_SPAN = 2.6;

function sanitizePositive(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

/**
 * Resolves viewport height defensively for mobile browsers whose collapsing
 * chrome expands innerHeight or visualViewport.height ahead of clientHeight.
 */
export function computeScrollProgress(
  input: ScrollProgressInput
): ScrollProgressResult {
  const scrollHeight = sanitizePositive(input.scrollHeight);
  const clientHeight = sanitizePositive(input.clientHeight);
  const innerHeight = sanitizePositive(input.innerHeight);
  const scale = input.visualViewportScale;
  const isPinchZoomed =
    typeof scale === "number" &&
    Number.isFinite(scale) &&
    scale > PINCH_ZOOM_SCALE_THRESHOLD;
  const vvHeight = isPinchZoomed
    ? 0
    : sanitizePositive(input.visualViewportHeight);

  const viewportHeight = Math.max(clientHeight, innerHeight, vvHeight);
  const scrollTotal = Math.max(0, scrollHeight - viewportHeight);
  const rawScrollTop = Number.isFinite(input.scrollTop) ? input.scrollTop : 0;
  const clampedScrollTop = Math.max(0, Math.min(scrollTotal, rawScrollTop));
  const tolerance = sanitizePositive(
    input.bottomTolerancePx ?? DEFAULT_BOTTOM_TOLERANCE_PX
  );
  const distanceFromBottom = Math.max(0, scrollTotal - rawScrollTop);
  const atBottom = scrollTotal > 0 && distanceFromBottom <= tolerance;

  const rawRatio = scrollTotal > 0 ? clampedScrollTop / scrollTotal : 0;
  const ratio = clampNormalizedProgress(atBottom ? 1 : rawRatio);
  const activeThreshold = input.activeRatio ?? DEFAULT_ACTIVE_RATIO;
  const completeThreshold = input.completeRatio ?? DEFAULT_COMPLETE_RATIO;

  ensures(
    isFiniteNumber(ratio) && ratio >= 0 && ratio <= 1,
    "computeScrollProgress ratio must stay strictly within [0, 1]"
  );
  ensures(
    !atBottom || ratio === 1,
    "computeScrollProgress ratio must equal 1 when atBottom is true"
  );

  return {
    ratio,
    isActive: ratio > activeThreshold,
    isComplete: atBottom || ratio >= completeThreshold,
    atBottom,
    scrollTop: asPixels(clampedScrollTop),
    scrollHeight: asPixels(scrollHeight),
    viewportHeight: asPixels(viewportHeight),
    scrollTotal: asPixels(scrollTotal),
    distanceFromBottom: asPixels(distanceFromBottom),
  };
}

/**
 * Tracks smoothed downward scroll velocity (px/ms) and preserves a short
 * peak-velocity window so natural touch deceleration still counts on arrival.
 */
export function createScrollVelocityTracker(
  options: ScrollVelocityTrackerOptions = {}
) {
  const windowMs = sanitizePositive(
    options.windowMs ?? DEFAULT_VELOCITY_WINDOW_MS
  );
  const minSampleDtMs = sanitizePositive(
    options.minSampleDtMs ?? DEFAULT_MIN_SAMPLE_DT_MS
  );
  const maxSampleGapMs = sanitizePositive(
    options.maxSampleGapMs ?? DEFAULT_MAX_SAMPLE_GAP_MS
  );

  let hasBaseline = false;
  let lastScrollTop = 0;
  let lastTimeMs = 0;
  let smoothedVelocity = 0;
  let samples: Array<{ timeMs: number; velocity: number }> = [];

  const prune = (nowMs: number): void => {
    const cutoff = nowMs - windowMs;
    if (samples.length === 0) return;
    samples = samples.filter(
      sample => sample.timeMs >= cutoff && sample.timeMs <= nowMs
    );
  };

  const getPeak = (nowMs: number): number => {
    prune(nowMs);
    let peak = 0;
    for (const sample of samples) {
      if (sample.velocity > peak) peak = sample.velocity;
    }
    return peak;
  };

  return {
    reset(): void {
      hasBaseline = false;
      lastScrollTop = 0;
      lastTimeMs = 0;
      smoothedVelocity = 0;
      samples = [];
    },
    getPeak(nowMs: number): number {
      if (!Number.isFinite(nowMs)) return 0;
      return getPeak(nowMs);
    },
    record(scrollTop: number, nowMs: number): number {
      if (!Number.isFinite(scrollTop) || !Number.isFinite(nowMs)) return 0;
      prune(nowMs);

      if (!hasBaseline) {
        hasBaseline = true;
        lastScrollTop = scrollTop;
        lastTimeMs = nowMs;
        smoothedVelocity = 0;
        return 0;
      }

      const dtMs = nowMs - lastTimeMs;
      if (dtMs < 0 || dtMs > maxSampleGapMs) {
        lastScrollTop = scrollTop;
        lastTimeMs = nowMs;
        smoothedVelocity = 0;
        return getPeak(nowMs);
      }

      if (dtMs < minSampleDtMs) {
        return getPeak(nowMs);
      }

      const dy = scrollTop - lastScrollTop;
      lastScrollTop = scrollTop;
      lastTimeMs = nowMs;

      if (dy < -1) {
        smoothedVelocity = 0;
        samples = [];
        return 0;
      }

      if (dy <= 0) {
        return getPeak(nowMs);
      }

      const instantVelocity = dy / dtMs;
      const alpha = Math.min(1, dtMs / 32);
      smoothedVelocity =
        smoothedVelocity > 0
          ? smoothedVelocity * (1 - alpha) + instantVelocity * alpha
          : instantVelocity;
      samples.push({ timeMs: nowMs, velocity: smoothedVelocity });
      return getPeak(nowMs);
    },
  };
}

export function computePulseIntensity(
  velocityPxPerMs: number,
  minVelocityPxPerMs: number = DEFAULT_MIN_PULSE_VELOCITY_PX_PER_MS
): NormalizedProgress {
  if (
    !Number.isFinite(velocityPxPerMs) ||
    velocityPxPerMs < minVelocityPxPerMs
  ) {
    return clampNormalizedProgress(0);
  }
  const normalized = Math.min(
    1,
    Math.max(
      0,
      (velocityPxPerMs - minVelocityPxPerMs) / MAX_PULSE_VELOCITY_SPAN
    )
  );
  return clampNormalizedProgress(
    Number(
      (MIN_PULSE_INTENSITY + normalized * (1 - MIN_PULSE_INTENSITY)).toFixed(3)
    )
  );
}

/**
 * Velocity-gated edge detector with upward hysteresis so overscroll bounces
 * cannot re-trigger the bottom pulse until scrolling back up meaningfully.
 */
export function createBottomArrivalDetector(
  options: BottomArrivalDetectorOptions = {}
) {
  const rearmDistancePx = sanitizePositive(
    options.rearmDistancePx ?? DEFAULT_REARM_DISTANCE_PX
  );
  const minVelocityPxPerMs = sanitizePositive(
    options.minVelocityPxPerMs ?? DEFAULT_MIN_PULSE_VELOCITY_PX_PER_MS
  );
  const minScrollDistancePx = sanitizePositive(
    options.minScrollDistancePx ?? DEFAULT_MIN_PULSE_SCROLL_TOTAL_PX
  );
  const minViewportRatio = sanitizePositive(
    options.minViewportRatio ?? DEFAULT_MIN_PULSE_VIEWPORT_RATIO
  );
  let armed = true;

  return {
    reset(): void {
      armed = true;
    },
    update(
      progress: {
        scrollTotal: number;
        atBottom: boolean;
        distanceFromBottom: number;
        viewportHeight?: number;
      },
      updateOptions?: { primeOnly?: boolean; velocityPxPerMs?: number }
    ): BottomArrivalResult {
      const requiredScrollTotal = Math.max(
        minScrollDistancePx,
        sanitizePositive(progress.viewportHeight) * minViewportRatio
      );
      if (
        progress.scrollTotal <= 0 ||
        progress.scrollTotal < requiredScrollTotal
      ) {
        armed = true;
        return { triggered: false, intensity: clampNormalizedProgress(0) };
      }

      if (progress.atBottom) {
        if (!armed) {
          return { triggered: false, intensity: clampNormalizedProgress(0) };
        }
        armed = false;
        if (updateOptions?.primeOnly) {
          return { triggered: false, intensity: clampNormalizedProgress(0) };
        }
        const velocity = updateOptions?.velocityPxPerMs ?? 0;
        const intensity = computePulseIntensity(velocity, minVelocityPxPerMs);
        return {
          triggered: intensity > 0,
          intensity,
        };
      }

      if (progress.distanceFromBottom >= rearmDistancePx) {
        armed = true;
      }
      return { triggered: false, intensity: clampNormalizedProgress(0) };
    },
  };
}

const DEFAULT_MANUAL_SCROLL_WINDOW_MS = 1400;
export const DEFAULT_PROGRAMMATIC_SUPPRESS_MS = 1000;

export function createManualScrollGate(
  options: { manualWindowMs?: number } = {}
) {
  const manualWindowMs = sanitizePositive(
    options.manualWindowMs ?? DEFAULT_MANUAL_SCROLL_WINDOW_MS
  );
  let lastManualAt = -Infinity;
  let suppressedUntil = -Infinity;

  return {
    reset(): void {
      lastManualAt = -Infinity;
      suppressedUntil = -Infinity;
    },
    recordManualIntent(nowMs: number): void {
      if (!Number.isFinite(nowMs)) return;
      lastManualAt = nowMs;
      // A fresh user scroll gesture ends any prior programmatic jump suppression.
      suppressedUntil = -Infinity;
    },
    suppress(
      nowMs: number,
      durationMs = DEFAULT_PROGRAMMATIC_SUPPRESS_MS
    ): void {
      if (!Number.isFinite(nowMs)) return;
      const safeDuration = sanitizePositive(durationMs);
      lastManualAt = -Infinity;
      suppressedUntil = Math.max(suppressedUntil, nowMs + safeDuration);
    },
    isSuppressed(nowMs: number): boolean {
      return Number.isFinite(nowMs) && nowMs < suppressedUntil;
    },
    isManualAllowed(nowMs: number): boolean {
      if (!Number.isFinite(nowMs) || nowMs < suppressedUntil) return false;
      return nowMs - lastManualAt <= manualWindowMs;
    },
  };
}
