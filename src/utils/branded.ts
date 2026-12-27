import {
  isFiniteNumber,
  isNonNegativeFinite,
  isPositiveFinite,
  isUnitInterval,
  requires,
} from "./contract";

type Brand<T, Name extends string> = T & { readonly __brand: Name };

export type Pixels = Brand<number, "Pixels">;
export type Milliseconds = Brand<number, "Milliseconds">;
export type NormalizedProgress = Brand<number, "NormalizedProgress">;
export type ClampedScale = Brand<number, "ClampedScale">;
export type ScrollVelocity = Brand<number, "ScrollVelocity">;

export function asPixels(value: number): Pixels {
  requires(isFiniteNumber(value), `Pixels must be finite, got ${value}`);
  return value as Pixels;
}

export function asMilliseconds(value: number): Milliseconds {
  requires(
    isNonNegativeFinite(value),
    `Milliseconds must be finite and >= 0, got ${value}`
  );
  return value as Milliseconds;
}

export function asNormalizedProgress(value: number): NormalizedProgress {
  requires(
    isUnitInterval(value),
    `NormalizedProgress must stay within [0, 1], got ${value}`
  );
  return value as NormalizedProgress;
}

export function clampNormalizedProgress(value: number): NormalizedProgress {
  const clamped = isFiniteNumber(value) ? Math.min(1, Math.max(0, value)) : 0;
  return clamped as NormalizedProgress;
}

export function asClampedScale(
  value: number,
  min = 0,
  max = Infinity
): ClampedScale {
  requires(
    isNonNegativeFinite(min) && !Number.isNaN(max) && min <= max,
    `ClampedScale bounds must be valid [>= 0, <= max], got [${min}, ${max}]`
  );
  requires(
    isPositiveFinite(value) && value >= min && value <= max,
    `ClampedScale must be positive finite within [${min}, ${max}], got ${value}`
  );
  return value as ClampedScale;
}

export function asScrollVelocity(value: number): ScrollVelocity {
  requires(
    isFiniteNumber(value),
    `ScrollVelocity must be finite px/ms, got ${value}`
  );
  return value as ScrollVelocity;
}
