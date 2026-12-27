import {
  asClampedScale,
  asMilliseconds,
  type ClampedScale,
  type Milliseconds,
} from "./branded";
import {
  ensures,
  isFiniteNumber,
  isPositiveFinite,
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
  dx: number;
  dy: number;
  sx: number;
  sy: number;
};

export function computeCriticalDamping(stiffness: number): number {
  const safeStiffness = Math.max(0, stiffness);
  return 2 * Math.sqrt(safeStiffness);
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

const MAX_DT = 0.05;
const SUBSTEP = 1 / 120;

export function stepSpring(
  state: SpringState,
  target: number,
  config: SpringConfig,
  dtSeconds: number
): SpringState {
  const mass = config.mass && config.mass > 0 ? config.mass : 1;
  requires(
    isPositiveFinite(config.stiffness) &&
      isPositiveFinite(config.damping) &&
      isPositiveFinite(mass),
    "stepSpring requires positive finite stiffness, damping, and mass"
  );
  requires(
    isFiniteNumber(state.position) &&
      isFiniteNumber(state.velocity) &&
      isFiniteNumber(target),
    "stepSpring requires finite position, velocity, and target"
  );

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

  const delta: FlipDelta = {
    dx: firstCx - lastCx,
    dy: firstCy - lastCy,
    sx: last.width > 0 ? first.width / last.width : 1,
    sy: last.height > 0 ? first.height / last.height : 1,
  };
  ensures(
    isFiniteNumber(delta.dx) &&
      isFiniteNumber(delta.dy) &&
      isFiniteNumber(delta.sx) &&
      isFiniteNumber(delta.sy),
    "computeFlipDelta must produce finite coordinates and scales"
  );
  return delta;
}

export function parseCssDurationMs(raw: string, fallbackMs: number): number {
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

export function bakeSpringTrajectory<K extends string>(
  initial: Record<K, SpringState | number>,
  targets: Record<K, number>,
  config: SpringConfig = SPRING_PRESETS.spatialFast
): BakedTrajectory<K> {
  const keys = Object.keys(targets) as K[];
  const intervalMs = Math.max(4, DEFAULT_SAMPLE_INTERVAL_MS);
  const dtSeconds = intervalMs / 1000;
  const maxSteps = Math.max(1, Math.ceil(MAX_SPRING_DURATION_MS / intervalMs));

  const states = {} as Record<K, SpringState>;
  const firstSample = {} as Record<K, number>;
  let allAtTarget = true;

  for (const key of keys) {
    const raw = initial[key];
    const startState: SpringState =
      typeof raw === "number" ? { position: raw, velocity: 0 } : { ...raw };
    states[key] = startState;
    firstSample[key] = startState.position;
    const tol = getSpringTolerance(key);
    if (!isSpringSettled(startState, targets[key], tol.pos, tol.vel)) {
      allAtTarget = false;
    }
  }

  if (allAtTarget) {
    const finalSample = {} as Record<K, number>;
    for (const key of keys) {
      finalSample[key] = targets[key];
    }
    return {
      durationMs: asMilliseconds(0),
      offsets: [0],
      samples: [finalSample],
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
    isPositiveFinite(durationMs) && offsets[offsets.length - 1] === 1,
    "bakeSpringTrajectory must produce a finite duration ending at offset 1"
  );
  return { durationMs, offsets, samples };
}

export function bakeCloseTrajectory(
  start: GpuVisualState,
  target: { x?: number; y: number; sx: number; sy: number; o?: number },
  durationMs: number,
  sampleIntervalMs = DEFAULT_SAMPLE_INTERVAL_MS
): BakedTrajectory<keyof GpuVisualState> {
  const safeDuration = Math.max(0, durationMs);
  const targetX = target.x ?? 0;
  const targetO = target.o ?? 0;

  if (safeDuration === 0) {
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
    Math.ceil(safeDuration / Math.max(4, sampleIntervalMs))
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

  return { durationMs: asMilliseconds(safeDuration), offsets, samples };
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
  return `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale3d(${sx.toFixed(4)}, ${sy.toFixed(4)}, 1)`;
}

export function computeCircularWipeRadius(
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number
): number {
  const safeW =
    Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 0;
  const safeH =
    Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 0;
  const safeX = Number.isFinite(x) ? x : 0;
  const safeY = Number.isFinite(y) ? y : 0;
  return Math.hypot(
    Math.max(safeX, safeW - safeX),
    Math.max(safeY, safeH - safeY)
  );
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
  const baked = bakeSpringTrajectory({ p: 0 }, { p: 1 }, config);
  const ox = originX.toFixed(1);
  const oy = originY.toFixed(1);
  const clipPaths = baked.samples.map(sample => {
    const r = Math.max(0, sample.p * endRadius);
    return `circle(${r.toFixed(1)}px at ${ox}px ${oy}px)`;
  });
  ensures(
    clipPaths.length === baked.offsets.length && clipPaths.length >= 2,
    "bakeCircularWipeTrajectory must emit matching offsets and clipPaths"
  );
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
): { x: number; y: number } {
  if (
    rect.width <= 0 ||
    rect.height <= 0 ||
    !Number.isFinite(cursorX) ||
    !Number.isFinite(cursorY)
  ) {
    return { x: 0, y: 0 };
  }
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const nx = Math.max(-1, Math.min(1, (cursorX - cx) / (rect.width / 2)));
  const ny = Math.max(-1, Math.min(1, (cursorY - cy) / (rect.height / 2)));
  return {
    x: Number((nx * maxPullPx).toFixed(2)),
    y: Number((ny * maxPullPx + baseLiftPx).toFixed(2)),
  };
}

export function computeRoundedRectRadiusAtAngle(
  theta: number,
  cornerRatio = 1 / 3
): number {
  const rho = Math.max(0, Math.min(0.5, cornerRatio));
  const c = 0.5 - rho;
  const u = Math.abs(Math.cos(theta));
  const v = Math.abs(Math.sin(theta));
  if (u * 0.5 <= c * v) return 0.5 / v;
  if (v * 0.5 <= c * u) return 0.5 / u;
  const sum = u + v;
  const disc = Math.max(0, c * c * sum * sum - (2 * c * c - rho * rho));
  return c * sum + Math.sqrt(disc);
}

export function computeCookie8RadiusAtAngle(
  theta: number,
  baseRadius = 0.445,
  amplitude = 0.048
): number {
  return baseRadius + amplitude * Math.cos(8 * theta);
}

export function buildMorphPolygonString(
  morphProgress: number,
  options?: { cornerRatio?: number; points?: number }
): string {
  const cornerRatio = options?.cornerRatio ?? 1 / 3;
  const points = Math.max(16, Math.round(options?.points ?? 48));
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
  durationMs: number;
  offsets: number[];
  clipPaths: string[];
  samples: number[];
} {
  const baked = bakeSpringTrajectory(
    { p: fromProgress },
    { p: toProgress },
    config
  );
  const samples = baked.samples.map(s => s.p);
  const clipPaths = samples.map(p => buildMorphPolygonString(p, options));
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
): Array<{ x: number; sx: number }> {
  const activeScaleX = options?.activeScaleX ?? 1.05;
  const neighborScaleX = options?.neighborScaleX ?? 0.97;
  const neighborShiftPx = options?.neighborShiftPx ?? 3;
  const maxGapPx = options?.maxGapPx ?? 110;
  const neutral = rects.map(() => ({ x: 0, sx: 1 }));
  const activeRect = rects[activeIndex];
  if (!activeRect || activeRect.width <= 0 || activeRect.height <= 0) {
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
        item.rect.width > 0 &&
        item.rect.height > 0 &&
        Math.abs(item.cy - activeCy) <= rowTol
    )
    .sort((a, b) => a.cx - b.cx);

  const pos = row.findIndex(item => item.index === activeIndex);
  if (pos === -1) return neutral;

  neutral[activeIndex] = { x: 0, sx: activeScaleX };

  const leftNeighbor = row[pos - 1];
  if (
    leftNeighbor &&
    activeRect.left - (leftNeighbor.rect.left + leftNeighbor.rect.width) <=
      maxGapPx
  ) {
    neutral[leftNeighbor.index] = { x: -neighborShiftPx, sx: neighborScaleX };
  }

  const rightNeighbor = row[pos + 1];
  if (
    rightNeighbor &&
    rightNeighbor.rect.left - (activeRect.left + activeRect.width) <= maxGapPx
  ) {
    neutral[rightNeighbor.index] = { x: neighborShiftPx, sx: neighborScaleX };
  }

  return neutral;
}

export function computeScrollRubberBand(
  signedVelocityPxPerMs: number,
  options?: { threshold?: number; minScale?: number; maxScale?: number }
): { sy: ClampedScale; origin: "top center" | "bottom center" } {
  const threshold = options?.threshold ?? 0.7;
  const minScale = options?.minScale ?? 0.988;
  const maxScale = options?.maxScale ?? 1.012;
  const v = Number.isFinite(signedVelocityPxPerMs) ? signedVelocityPxPerMs : 0;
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
    isFiniteNumber(clampedSy) && clampedSy >= minScale && clampedSy <= maxScale,
    "computeScrollRubberBand scaleY must remain within [minScale, maxScale]"
  );
  return { sy: clampedSy, origin };
}
