import {
  asClampedScale,
  asMilliseconds,
  asPixels,
  type ClampedScale,
  type Milliseconds,
  type Pixels,
} from "./branded";
import {
  ensures,
  invariant,
  isFiniteNumber,
  isNonNegativeFinite,
  isPositiveFinite,
  isUnitInterval,
  requires,
} from "./contract";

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
  dx: Pixels;
  dy: Pixels;
  sx: ClampedScale;
  sy: ClampedScale;
};

function isFiniteNonNegRect(rect: RectLike): boolean {
  return (
    isFiniteNumber(rect.left) &&
    isFiniteNumber(rect.top) &&
    isNonNegativeFinite(rect.width) &&
    isNonNegativeFinite(rect.height)
  );
}

function resolveSpringMass(config: SpringConfig): number {
  requires(
    isPositiveFinite(config.stiffness) && isPositiveFinite(config.damping),
    "Spring requires positive finite stiffness and damping"
  );
  if (config.mass !== undefined) {
    requires(
      isPositiveFinite(config.mass),
      `Spring mass must be positive finite, got ${config.mass}`
    );
  }
  return config.mass ?? 1;
}

export function computeCriticalDamping(stiffness: number, mass = 1): number {
  requires(
    isNonNegativeFinite(stiffness) && isPositiveFinite(mass),
    "computeCriticalDamping requires non-negative finite stiffness and positive finite mass"
  );
  const damping = 2 * Math.sqrt(stiffness * mass);
  ensures(
    isNonNegativeFinite(damping),
    "computeCriticalDamping output must be non-negative finite"
  );
  return damping;
}

export function computeDampingRatio(config: SpringConfig): number {
  const mass = resolveSpringMass(config);
  const critical = computeCriticalDamping(config.stiffness, mass);
  const zeta = config.damping / critical;
  ensures(
    isPositiveFinite(zeta),
    "computeDampingRatio must be positive finite"
  );
  return zeta;
}

export const SPRING_PRESETS = {
  spatialFast: { stiffness: 380, damping: 28, mass: 1 },
  spatialDefault: { stiffness: 280, damping: 26, mass: 1 },
  effectsFast: {
    stiffness: 1200,
    damping: computeCriticalDamping(1200),
    mass: 1,
  },
  effectsDefault: {
    stiffness: 680,
    damping: computeCriticalDamping(680),
    mass: 1,
  },
  press: { stiffness: 360, damping: 22, mass: 1 },
  sheet: { stiffness: 300, damping: 28, mass: 1 },
} satisfies Record<string, SpringConfig>;

for (const key of [
  "spatialFast",
  "spatialDefault",
  "press",
  "sheet",
] as const) {
  const zeta = computeDampingRatio(SPRING_PRESETS[key]);
  invariant(
    zeta > 0 && zeta < 1,
    `MD3E spatial preset "${key}" must remain underdamped (zeta=${zeta})`
  );
}

for (const key of ["effectsFast", "effectsDefault"] as const) {
  const zeta = computeDampingRatio(SPRING_PRESETS[key]);
  invariant(
    Math.abs(zeta - 1) < 1e-6,
    `MD3E effects preset "${key}" must remain critically damped (zeta=${zeta})`
  );
}

invariant(
  SPRING_PRESETS.spatialFast.stiffness >
    SPRING_PRESETS.spatialDefault.stiffness &&
    SPRING_PRESETS.effectsFast.stiffness >
      SPRING_PRESETS.effectsDefault.stiffness,
  "MD3E fast spring presets must maintain strictly higher stiffness than default presets"
);

const MAX_DT = 0.05;
const SUBSTEP = 1 / 120;

export function stepSpring(
  state: SpringState,
  target: number,
  config: SpringConfig,
  dtSeconds: number
): SpringState {
  const mass = resolveSpringMass(config);
  requires(
    isFiniteNumber(state.position) &&
      isFiniteNumber(state.velocity) &&
      isFiniteNumber(target),
    "stepSpring requires finite position, velocity, and target"
  );
  requires(
    isNonNegativeFinite(dtSeconds),
    `stepSpring requires non-negative finite dtSeconds, got ${dtSeconds}`
  );

  const clampedDt = Math.min(dtSeconds, MAX_DT);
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

  ensures(
    isFiniteNumber(position) && isFiniteNumber(velocity),
    "stepSpring output must be finite"
  );
  return { position, velocity };
}

export function getSpringTolerance(key: string): { pos: number; vel: number } {
  if (
    key === "s" ||
    key === "sx" ||
    key === "sy" ||
    key === "o" ||
    key === "p"
  ) {
    return { pos: 0.001, vel: 0.005 };
  }
  return { pos: 0.05, vel: 0.05 };
}

export function isSpringSettled(
  state: SpringState,
  target: number,
  posEpsilon: number,
  velEpsilon: number
): boolean {
  requires(
    isFiniteNumber(state.position) &&
      isFiniteNumber(state.velocity) &&
      isFiniteNumber(target) &&
      isPositiveFinite(posEpsilon) &&
      isPositiveFinite(velEpsilon),
    "isSpringSettled requires finite state/target and positive finite tolerances"
  );
  return (
    Math.abs(state.position - target) <= posEpsilon &&
    Math.abs(state.velocity) <= velEpsilon
  );
}

export function rubberBand(
  offset: number,
  dimension: number,
  resistance = 0.55
): Pixels {
  requires(
    isFiniteNumber(resistance) && resistance > 0 && resistance <= 1,
    `rubberBand resistance must stay within (0, 1], got ${resistance}`
  );
  if (!isPositiveFinite(dimension) || !isFiniteNumber(offset) || offset === 0) {
    return asPixels(0);
  }
  const abs = Math.abs(offset);
  const damped =
    (dimension * abs * resistance) / (dimension + abs * resistance);
  const signed = Math.sign(offset) * damped;
  ensures(
    Math.abs(signed) < dimension,
    "rubberBand displacement magnitude must remain strictly less than dimension"
  );
  return asPixels(signed);
}

export function shouldDismissGesture(
  distance: number,
  velocityPxPerSec: number,
  distanceThreshold = 56,
  velocityThreshold = 420
): boolean {
  requires(
    isFiniteNumber(distance) &&
      isFiniteNumber(velocityPxPerSec) &&
      isPositiveFinite(distanceThreshold) &&
      isPositiveFinite(velocityThreshold),
    "shouldDismissGesture requires finite kinematics and positive finite thresholds"
  );
  if (distance <= 0) return false;
  return distance >= distanceThreshold || velocityPxPerSec >= velocityThreshold;
}

export function computeFlipDelta(first: RectLike, last: RectLike): FlipDelta {
  requires(
    isFiniteNonNegRect(first) && isFiniteNonNegRect(last),
    "computeFlipDelta requires finite non-negative rectangles"
  );
  const firstCx = first.left + first.width / 2;
  const firstCy = first.top + first.height / 2;
  const lastCx = last.left + last.width / 2;
  const lastCy = last.top + last.height / 2;

  const delta: FlipDelta = {
    dx: asPixels(firstCx - lastCx),
    dy: asPixels(firstCy - lastCy),
    sx: asClampedScale(
      first.width > 0 && last.width > 0 ? first.width / last.width : 1
    ),
    sy: asClampedScale(
      first.height > 0 && last.height > 0 ? first.height / last.height : 1
    ),
  };
  ensures(
    isPositiveFinite(delta.sx) && isPositiveFinite(delta.sy),
    "computeFlipDelta must produce positive finite scales"
  );
  return delta;
}

export function computeConcentricRadius(
  outerRadiusPx: number,
  paddingPx: number
): Pixels {
  requires(
    isNonNegativeFinite(outerRadiusPx) && isNonNegativeFinite(paddingPx),
    "computeConcentricRadius requires non-negative finite outer radius and padding"
  );
  const inner = Math.max(0, outerRadiusPx - paddingPx);
  ensures(
    Math.abs(inner - Math.max(0, outerRadiusPx - paddingPx)) <= 0.5,
    "MD3E concentric radius must satisfy |R_inner - max(0, R_outer - padding)| <= 0.5px"
  );
  return asPixels(inner);
}

export function parseCssDurationMs(raw: string, fallbackMs: number): number {
  requires(
    isNonNegativeFinite(fallbackMs),
    `parseCssDurationMs fallback must be non-negative finite, got ${fallbackMs}`
  );
  const trimmed = raw.trim();
  if (!trimmed) return fallbackMs;
  const match = /^(-?\d+(?:\.\d+)?|\.\d+)\s*(ms|s)?$/i.exec(trimmed);
  if (!match) return fallbackMs;
  const value = Number.parseFloat(match[1]);
  if (!Number.isFinite(value) || value < 0) return fallbackMs;
  return match[2]?.toLowerCase() === "s" ? value * 1000 : value;
}

function sampleCloseEasing(rawProgress: number): {
  progress: number;
  spatialEase: number;
  opacityFactor: number;
} {
  const progress = Math.min(1, Math.max(0, rawProgress));
  return {
    progress,
    spatialEase: 1 - Math.pow(1 - progress, 2.2),
    opacityFactor: Math.pow(1 - progress, 1.65),
  };
}

export type GpuVisualState = {
  x: number;
  y: number;
  sx: number;
  sy: number;
  o: number;
};

export type BakedTrajectory<K extends string> = {
  durationMs: Milliseconds;
  offsets: number[];
  samples: Array<Record<K, number>>;
};

const DEFAULT_SAMPLE_INTERVAL_MS = 8;
const MAX_SPRING_DURATION_MS = 1500;

function initBakedStates<K extends string>(
  keys: K[],
  initial: Record<K, SpringState | number>,
  targets: Record<K, number>
): {
  states: Record<K, SpringState>;
  startStates: Record<K, SpringState>;
  firstSample: Record<K, number>;
  allAtTarget: boolean;
} {
  const states = {} as Record<K, SpringState>;
  const startStates = {} as Record<K, SpringState>;
  const firstSample = {} as Record<K, number>;
  let allAtTarget = true;

  for (const key of keys) {
    const raw = initial[key];
    const startState: SpringState =
      typeof raw === "number" ? { position: raw, velocity: 0 } : { ...raw };
    requires(
      isFiniteNumber(startState.position) &&
        isFiniteNumber(startState.velocity) &&
        isFiniteNumber(targets[key]),
      `bakeSpringTrajectory requires finite initial/target values for "${key}"`
    );
    states[key] = startState;
    startStates[key] = { ...startState };
    firstSample[key] = startState.position;
    const tol = getSpringTolerance(key);
    if (!isSpringSettled(startState, targets[key], tol.pos, tol.vel)) {
      allAtTarget = false;
    }
  }
  return { states, startStates, firstSample, allAtTarget };
}

export function bakeSpringTrajectory<K extends string>(
  initial: Record<K, SpringState | number>,
  targets: Record<K, number>,
  config: SpringConfig = SPRING_PRESETS.spatialFast
): BakedTrajectory<K> {
  const keys = Object.keys(targets) as K[];
  requires(keys.length > 0, "bakeSpringTrajectory requires at least one key");
  const zeta = computeDampingRatio(config);

  const intervalMs = Math.max(4, DEFAULT_SAMPLE_INTERVAL_MS);
  const dtSeconds = intervalMs / 1000;
  const maxSteps = Math.max(1, Math.ceil(MAX_SPRING_DURATION_MS / intervalMs));
  const { states, startStates, firstSample, allAtTarget } = initBakedStates(
    keys,
    initial,
    targets
  );

  if (allAtTarget) {
    return {
      durationMs: asMilliseconds(0),
      offsets: [0],
      samples: [{ ...targets }],
    };
  }

  const times: number[] = [0];
  const samples: Array<Record<K, number>> = [firstSample];

  let elapsedMs = 0;
  for (let step = 1; step <= maxSteps; step++) {
    elapsedMs = step * intervalMs;
    const frame = {} as Record<K, number>;
    let settled = true;

    for (const key of keys) {
      const next = stepSpring(states[key], targets[key], config, dtSeconds);
      const tol = getSpringTolerance(key);
      if (isSpringSettled(next, targets[key], tol.pos, tol.vel)) {
        states[key] = { position: targets[key], velocity: 0 };
      } else {
        states[key] = next;
        settled = false;
      }
      frame[key] = states[key].position;
    }

    times.push(elapsedMs);
    samples.push(frame);
    if (settled) break;
  }

  const last = samples[samples.length - 1];
  for (const key of keys) {
    last[key] = targets[key];
  }

  const durationMs = asMilliseconds(Math.max(intervalMs, elapsedMs));
  const offsets = times.map((t, i) =>
    i === times.length - 1 ? 1 : t / durationMs
  );
  ensures(
    isPositiveFinite(durationMs) &&
      offsets.length === samples.length &&
      offsets[0] === 0 &&
      offsets[offsets.length - 1] === 1,
    "bakeSpringTrajectory must produce finite positive duration and normalized [0, 1] offsets"
  );
  if (zeta >= 1 - 1e-6) {
    assertCriticalNoOvershoot(samples, keys, startStates, targets);
  }
  return { durationMs, offsets, samples };
}

function assertCriticalNoOvershoot<K extends string>(
  samples: Array<Record<K, number>>,
  keys: K[],
  startStates: Record<K, SpringState>,
  targets: Record<K, number>
): void {
  for (const key of keys) {
    if (startStates[key].velocity !== 0) continue;
    const lo = Math.min(startStates[key].position, targets[key]) - 1e-4;
    const hi = Math.max(startStates[key].position, targets[key]) + 1e-4;
    ensures(
      samples.every(s => s[key] >= lo && s[key] <= hi),
      `Critically damped trajectory for "${key}" must not overshoot from rest`
    );
  }
}

export function bakeCloseTrajectory(
  start: GpuVisualState,
  target: { x?: number; y: number; sx: number; sy: number; o?: number },
  durationMs: number,
  sampleIntervalMs = DEFAULT_SAMPLE_INTERVAL_MS
): BakedTrajectory<keyof GpuVisualState> {
  requires(
    isNonNegativeFinite(durationMs) && isPositiveFinite(sampleIntervalMs),
    "bakeCloseTrajectory requires non-negative durationMs and positive sampleIntervalMs"
  );
  const targetX = target.x ?? 0;
  const targetO = target.o ?? 0;
  requires(
    isFiniteNumber(start.x) &&
      isFiniteNumber(start.y) &&
      isFiniteNumber(start.sx) &&
      isFiniteNumber(start.sy) &&
      isFiniteNumber(start.o) &&
      isFiniteNumber(targetX) &&
      isFiniteNumber(target.y) &&
      isFiniteNumber(target.sx) &&
      isFiniteNumber(target.sy) &&
      isFiniteNumber(targetO),
    "bakeCloseTrajectory requires finite start and target visual states"
  );

  if (durationMs === 0) {
    return {
      durationMs: asMilliseconds(0),
      offsets: [0],
      samples: [
        { x: targetX, y: target.y, sx: target.sx, sy: target.sy, o: targetO },
      ],
    };
  }

  const steps = Math.max(
    1,
    Math.ceil(durationMs / Math.max(4, sampleIntervalMs))
  );
  const offsets: number[] = [];
  const samples: GpuVisualState[] = [];

  for (let i = 0; i <= steps; i++) {
    const rawProgress = i / steps;
    const { progress, spatialEase, opacityFactor } =
      sampleCloseEasing(rawProgress);
    offsets.push(progress);
    samples.push({
      x: start.x + (targetX - start.x) * spatialEase,
      y: start.y + (target.y - start.y) * spatialEase,
      sx: start.sx + (target.sx - start.sx) * spatialEase,
      sy: start.sy + (target.sy - start.sy) * spatialEase,
      o: targetO + (start.o - targetO) * opacityFactor,
    });
  }

  ensures(
    offsets.length === samples.length &&
      offsets[0] === 0 &&
      offsets[offsets.length - 1] === 1,
    "bakeCloseTrajectory must emit aligned normalized [0, 1] offsets and samples"
  );
  return { durationMs: asMilliseconds(durationMs), offsets, samples };
}

export function parseMatrixTransform(matrixStr: string): {
  x: number;
  y: number;
  sx: number;
  sy: number;
} {
  const fallback = { x: 0, y: 0, sx: 1, sy: 1 };
  if (!matrixStr || matrixStr === "none") return fallback;

  const trimmed = matrixStr.trim();
  const is3d = trimmed.startsWith("matrix3d(");
  const is2d = trimmed.startsWith("matrix(");
  if (!is2d && !is3d) return fallback;

  const end = trimmed.lastIndexOf(")");
  if (end <= 0) return fallback;
  const inner = trimmed.slice(trimmed.indexOf("(") + 1, end);
  const vals = inner.split(",").map(v => Number.parseFloat(v.trim()));
  if (vals.some(v => !Number.isFinite(v))) return fallback;

  if (is3d && vals.length === 16) {
    return {
      x: vals[12],
      y: vals[13],
      sx: Math.hypot(vals[0], vals[1], vals[2]) || 1,
      sy: Math.hypot(vals[4], vals[5], vals[6]) || 1,
    };
  }
  if (is2d && vals.length === 6) {
    return {
      x: vals[4],
      y: vals[5],
      sx: Math.hypot(vals[0], vals[1]) || 1,
      sy: Math.hypot(vals[2], vals[3]) || 1,
    };
  }
  return fallback;
}

export function parseScaleValue(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "none") return 1;
  const first = trimmed.split(/\s+/)[0];
  const parsed = Number.parseFloat(first);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

export function formatGpuTransform(
  x: number,
  y: number,
  sx: number,
  sy: number
): string {
  requires(
    isFiniteNumber(x) &&
      isFiniteNumber(y) &&
      isFiniteNumber(sx) &&
      isFiniteNumber(sy),
    "formatGpuTransform requires finite transform components"
  );
  return `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale3d(${sx.toFixed(4)}, ${sy.toFixed(4)}, 1)`;
}

export function computeCircularWipeRadius(
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number
): Pixels {
  const safeW = isPositiveFinite(viewportWidth) ? viewportWidth : 0;
  const safeH = isPositiveFinite(viewportHeight) ? viewportHeight : 0;
  const safeX = isFiniteNumber(x) ? x : 0;
  const safeY = isFiniteNumber(y) ? y : 0;
  const radius = Math.hypot(
    Math.max(safeX, safeW - safeX),
    Math.max(safeY, safeH - safeY)
  );
  ensures(
    isNonNegativeFinite(radius) &&
      (safeW > 0 && safeH > 0
        ? radius >= Math.hypot(safeW / 2, safeH / 2) - 1e-6
        : radius === 0),
    "computeCircularWipeRadius must cover the farthest viewport corner"
  );
  return asPixels(radius);
}

export type BakedCircularWipe = {
  durationMs: Milliseconds;
  offsets: number[];
  clipPaths: string[];
};

export function bakeCircularWipeTrajectory(
  originX: number,
  originY: number,
  endRadius: number,
  config: SpringConfig = SPRING_PRESETS.effectsDefault
): BakedCircularWipe {
  requires(
    isFiniteNumber(originX) && isFiniteNumber(originY),
    "bakeCircularWipeTrajectory requires finite origin coordinates"
  );
  requires(
    isPositiveFinite(endRadius),
    `bakeCircularWipeTrajectory requires positive finite radius, got ${endRadius}`
  );
  const zeta = computeDampingRatio(config);
  const baked = bakeSpringTrajectory({ p: 0 }, { p: 1 }, config);
  const ox = originX.toFixed(1);
  const oy = originY.toFixed(1);
  const radii: number[] = [];
  const clipPaths = baked.samples.map(sample => {
    const r = Math.max(0, sample.p * endRadius);
    radii.push(r);
    return `circle(${r.toFixed(1)}px at ${ox}px ${oy}px)`;
  });
  ensures(
    clipPaths.length === baked.offsets.length && clipPaths.length >= 2,
    "bakeCircularWipeTrajectory must emit matching offsets and clipPaths"
  );
  if (zeta >= 1 - 1e-6) {
    ensures(
      radii.every((r, idx) => idx === 0 || r >= radii[idx - 1] - 1e-6),
      "Critically damped circular wipe radii must be non-decreasing"
    );
  }
  return {
    durationMs: baked.durationMs,
    offsets: baked.offsets,
    clipPaths,
  };
}

export function computeMagneticPull(
  cursorX: number,
  cursorY: number,
  rect: RectLike,
  maxPullPx = 5,
  baseLiftPx = -2
): { x: Pixels; y: Pixels } {
  requires(
    isNonNegativeFinite(maxPullPx) && isFiniteNumber(baseLiftPx),
    "computeMagneticPull requires non-negative maxPullPx and finite baseLiftPx"
  );
  if (
    !isPositiveFinite(rect.width) ||
    !isPositiveFinite(rect.height) ||
    !isFiniteNumber(rect.left) ||
    !isFiniteNumber(rect.top) ||
    !isFiniteNumber(cursorX) ||
    !isFiniteNumber(cursorY)
  ) {
    return { x: asPixels(0), y: asPixels(0) };
  }
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const nx = Math.max(-1, Math.min(1, (cursorX - cx) / (rect.width / 2)));
  const ny = Math.max(-1, Math.min(1, (cursorY - cy) / (rect.height / 2)));
  const x = asPixels(Number((nx * maxPullPx).toFixed(2)));
  const y = asPixels(Number((ny * maxPullPx + baseLiftPx).toFixed(2)));
  ensures(
    Math.abs(x) <= maxPullPx + 0.01 &&
      Math.abs(y - baseLiftPx) <= maxPullPx + 0.01,
    "computeMagneticPull must clamp offset within maxPullPx around baseLiftPx"
  );
  return { x, y };
}

export function computeRoundedRectRadiusAtAngle(
  theta: number,
  cornerRatio = 1 / 3
): number {
  requires(
    isFiniteNumber(theta) &&
      isFiniteNumber(cornerRatio) &&
      cornerRatio >= 0 &&
      cornerRatio <= 0.5,
    `computeRoundedRectRadiusAtAngle requires finite theta and cornerRatio in [0, 0.5], got ${cornerRatio}`
  );
  const c = 0.5 - cornerRatio;
  const u = Math.abs(Math.cos(theta));
  const v = Math.abs(Math.sin(theta));
  let radius: number;
  if (u * 0.5 <= c * v) {
    radius = 0.5 / v;
  } else if (v * 0.5 <= c * u) {
    radius = 0.5 / u;
  } else {
    const sum = u + v;
    const disc = Math.max(
      0,
      c * c * sum * sum - (2 * c * c - cornerRatio ** 2)
    );
    radius = c * sum + Math.sqrt(disc);
  }
  ensures(
    isPositiveFinite(radius) &&
      radius >= 0.5 - 1e-9 &&
      radius <= Math.SQRT1_2 + 1e-9,
    "Rounded-rect polar radius must remain within [0.5, sqrt(0.5)]"
  );
  return radius;
}

export function computeCookie8RadiusAtAngle(
  theta: number,
  baseRadius = 0.445,
  amplitude = 0.048
): number {
  requires(
    isFiniteNumber(theta) &&
      isPositiveFinite(baseRadius) &&
      isFiniteNumber(amplitude) &&
      Math.abs(amplitude) < baseRadius,
    "computeCookie8RadiusAtAngle requires finite theta, positive baseRadius, and |amplitude| < baseRadius"
  );
  const radius = baseRadius + amplitude * Math.cos(8 * theta);
  ensures(
    isPositiveFinite(radius) &&
      radius >= baseRadius - Math.abs(amplitude) - 1e-9 &&
      radius <= baseRadius + Math.abs(amplitude) + 1e-9,
    "Cookie_8 polar radius must remain bounded within baseRadius +/- |amplitude|"
  );
  return radius;
}

export function buildMorphPolygonString(
  morphProgress: number,
  options?: { cornerRatio?: number; points?: number }
): string {
  requires(
    isFiniteNumber(morphProgress),
    `buildMorphPolygonString requires finite morphProgress, got ${morphProgress}`
  );
  const cornerRatio = options?.cornerRatio ?? 1 / 3;
  const rawPoints = options?.points ?? 48;
  requires(
    isFiniteNumber(cornerRatio) && cornerRatio >= 0 && cornerRatio <= 0.5,
    `buildMorphPolygonString cornerRatio must be within [0, 0.5], got ${cornerRatio}`
  );
  requires(
    isFiniteNumber(rawPoints) && rawPoints >= 16,
    `buildMorphPolygonString requires points >= 16, got ${rawPoints}`
  );
  const points = Math.round(rawPoints);
  const t = Math.max(-0.15, Math.min(1.15, morphProgress));
  const coords: string[] = [];

  for (let i = 0; i < points; i++) {
    const theta = (2 * Math.PI * i) / points;
    const rRect = computeRoundedRectRadiusAtAngle(theta, cornerRatio);
    const rCookie = computeCookie8RadiusAtAngle(theta);
    const r = rRect + (rCookie - rRect) * t;
    const x = Math.max(0, Math.min(100, 50 + r * 100 * Math.cos(theta)));
    const y = Math.max(0, Math.min(100, 50 + r * 100 * Math.sin(theta)));
    coords.push(`${x.toFixed(2)}% ${y.toFixed(2)}%`);
  }

  ensures(
    coords.length === points,
    "buildMorphPolygonString must preserve constant vertex count"
  );
  return `polygon(${coords.join(", ")})`;
}

export function bakeShapeMorphTrajectory(
  fromProgress: number,
  toProgress: number,
  config: SpringConfig = SPRING_PRESETS.spatialDefault,
  options?: { cornerRatio?: number; points?: number }
): {
  durationMs: Milliseconds;
  offsets: number[];
  clipPaths: string[];
  samples: number[];
} {
  requires(
    isFiniteNumber(fromProgress) && isFiniteNumber(toProgress),
    "bakeShapeMorphTrajectory requires finite progress endpoints"
  );
  const baked = bakeSpringTrajectory(
    { p: fromProgress },
    { p: toProgress },
    config
  );
  const samples = baked.samples.map(s => s.p);
  const clipPaths = samples.map(p => buildMorphPolygonString(p, options));
  ensures(
    clipPaths.length === baked.offsets.length &&
      samples.length === baked.offsets.length,
    "bakeShapeMorphTrajectory must emit aligned offsets, samples, and clipPaths"
  );
  return {
    durationMs: baked.durationMs,
    offsets: baked.offsets,
    clipPaths,
    samples,
  };
}

export function computeSqueezeTargets(
  rects: RectLike[],
  activeIndex: number,
  options?: {
    activeScaleX?: number;
    neighborScaleX?: number;
    neighborShiftPx?: number;
    maxGapPx?: number;
  }
): Array<{ x: Pixels; sx: ClampedScale }> {
  const activeScaleX = options?.activeScaleX ?? 1.05;
  const neighborScaleX = options?.neighborScaleX ?? 0.97;
  const neighborShiftPx = options?.neighborShiftPx ?? 3;
  const maxGapPx = options?.maxGapPx ?? 110;
  requires(
    Number.isInteger(activeIndex) &&
      isPositiveFinite(activeScaleX) &&
      isPositiveFinite(neighborScaleX) &&
      isNonNegativeFinite(neighborShiftPx) &&
      isNonNegativeFinite(maxGapPx),
    "computeSqueezeTargets requires integer activeIndex and positive scales / non-negative shift & gap"
  );

  const neutral: Array<{ x: Pixels; sx: ClampedScale }> = rects.map(() => ({
    x: asPixels(0),
    sx: asClampedScale(1),
  }));
  const activeRect = rects[activeIndex];
  if (
    !activeRect ||
    !isFiniteNonNegRect(activeRect) ||
    activeRect.width <= 0 ||
    activeRect.height <= 0
  ) {
    return neutral;
  }

  const activeCy = activeRect.top + activeRect.height / 2;
  const rowTol = Math.max(activeRect.height * 0.6, 16);
  const row = rects
    .map((rect, index) => ({
      index,
      rect,
      cx: rect.left + rect.width / 2,
      cy: rect.top + rect.height / 2,
    }))
    .filter(
      item =>
        isFiniteNonNegRect(item.rect) &&
        item.rect.width > 0 &&
        item.rect.height > 0 &&
        Math.abs(item.cy - activeCy) <= rowTol
    )
    .sort((a, b) => a.cx - b.cx);

  const pos = row.findIndex(item => item.index === activeIndex);
  if (pos === -1) return neutral;

  neutral[activeIndex] = { x: asPixels(0), sx: asClampedScale(activeScaleX) };

  const leftNeighbor = row[pos - 1];
  if (
    leftNeighbor &&
    activeRect.left - (leftNeighbor.rect.left + leftNeighbor.rect.width) <=
      maxGapPx
  ) {
    neutral[leftNeighbor.index] = {
      x: asPixels(-neighborShiftPx),
      sx: asClampedScale(neighborScaleX),
    };
  }

  const rightNeighbor = row[pos + 1];
  if (
    rightNeighbor &&
    rightNeighbor.rect.left - (activeRect.left + activeRect.width) <= maxGapPx
  ) {
    neutral[rightNeighbor.index] = {
      x: asPixels(neighborShiftPx),
      sx: asClampedScale(neighborScaleX),
    };
  }

  ensures(
    neutral.length === rects.length &&
      neutral.every(item => Math.abs(item.x) <= neighborShiftPx),
    "computeSqueezeTargets must preserve item count and bound neighbor shifts"
  );
  return neutral;
}

export function computeScrollRubberBand(
  signedVelocityPxPerMs: number,
  options?: { threshold?: number; minScale?: number; maxScale?: number }
): { sy: ClampedScale; origin: "top center" | "bottom center" } {
  const threshold = options?.threshold ?? 0.7;
  const minScale = options?.minScale ?? 0.988;
  const maxScale = options?.maxScale ?? 1.012;
  requires(
    isPositiveFinite(threshold) &&
      isPositiveFinite(minScale) &&
      isPositiveFinite(maxScale) &&
      minScale <= 1 &&
      maxScale >= 1,
    "computeScrollRubberBand requires positive threshold and scale range spanning 1"
  );
  const v = isFiniteNumber(signedVelocityPxPerMs) ? signedVelocityPxPerMs : 0;
  const origin = v < 0 ? "bottom center" : "top center";
  const absV = Math.abs(v);
  if (absV < threshold) {
    return { sy: asClampedScale(1, minScale, maxScale), origin };
  }
  const excess = absV - threshold;
  const factor = excess / (excess + 3.2);
  const sy = v >= 0 ? 1 + (maxScale - 1) * factor : 1 - (1 - minScale) * factor;
  const clampedSy = asClampedScale(Number(sy.toFixed(4)), minScale, maxScale);
  ensures(
    isUnitInterval(factor) && clampedSy >= minScale && clampedSy <= maxScale,
    "computeScrollRubberBand scaleY must remain within [minScale, maxScale]"
  );
  return { sy: clampedSy, origin };
}
