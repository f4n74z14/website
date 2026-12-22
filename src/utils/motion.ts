export type SpringConfig = {
  stiffness: number;
  damping: number;
  mass?: number;
};

export type SpringState = {
  position: number;
  velocity: number;
};

export type RectLike = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type FlipDelta = {
  dx: number;
  dy: number;
  sx: number;
  sy: number;
};

export const SPRING_PRESETS = {
  spatialFast: { stiffness: 380, damping: 28, mass: 1 },
  spatialDefault: { stiffness: 280, damping: 26, mass: 1 },
  press: { stiffness: 360, damping: 22, mass: 1 },
  sheet: { stiffness: 300, damping: 28, mass: 1 },
} satisfies Record<string, SpringConfig>;

const MAX_DT = 0.05;
const SUBSTEP = 1 / 120;

export function stepSpring(
  state: SpringState,
  target: number,
  config: SpringConfig,
  dtSeconds: number
): SpringState {
  const mass = config.mass && config.mass > 0 ? config.mass : 1;
  const clampedDt = Math.max(0, Math.min(dtSeconds, MAX_DT));
  if (clampedDt === 0) return state;

  const steps = Math.max(1, Math.ceil(clampedDt / SUBSTEP));
  const stepDt = clampedDt / steps;
  let { position, velocity } = state;

  for (let i = 0; i < steps; i++) {
    const force = -config.stiffness * (position - target);
    const damper = -config.damping * velocity;
    velocity += ((force + damper) / mass) * stepDt;
    position += velocity * stepDt;
  }

  return { position, velocity };
}

export function isSpringSettled(
  state: SpringState,
  target: number,
  posEpsilon = 0.05,
  velEpsilon = 0.05
): boolean {
  return (
    Math.abs(state.position - target) <= posEpsilon &&
    Math.abs(state.velocity) <= velEpsilon
  );
}

export function rubberBand(
  offset: number,
  dimension: number,
  resistance = 0.55
): number {
  if (dimension <= 0 || !Number.isFinite(offset)) return 0;
  const abs = Math.abs(offset);
  const damped =
    (dimension * abs * resistance) / (dimension + abs * resistance);
  return Math.sign(offset) * damped;
}

export function shouldDismissGesture(
  distance: number,
  velocityPxPerSec: number,
  distanceThreshold = 56,
  velocityThreshold = 420
): boolean {
  if (distance <= 0) return false;
  return distance >= distanceThreshold || velocityPxPerSec >= velocityThreshold;
}

export function computeFlipDelta(first: RectLike, last: RectLike): FlipDelta {
  const firstCx = first.left + first.width / 2;
  const firstCy = first.top + first.height / 2;
  const lastCx = last.left + last.width / 2;
  const lastCy = last.top + last.height / 2;

  return {
    dx: firstCx - lastCx,
    dy: firstCy - lastCy,
    sx: last.width > 0 ? first.width / last.width : 1,
    sy: last.height > 0 ? first.height / last.height : 1,
  };
}

export function parseCssDurationMs(
  raw: string | null | undefined,
  fallbackMs: number
): number {
  const trimmed = raw?.trim();
  if (!trimmed) return fallbackMs;
  const match = /^(-?\d+(?:\.\d+)?|\.\d+)\s*(ms|s)?$/i.exec(trimmed);
  if (!match) return fallbackMs;
  const value = Number.parseFloat(match[1]);
  if (!Number.isFinite(value) || value < 0) return fallbackMs;
  return match[2]?.toLowerCase() === "s" ? value * 1000 : value;
}
