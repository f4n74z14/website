import { nordPalette } from "../constants/nord";
import {
  asClampedScale,
  asNormalizedProgress,
  asPixels,
  clampNormalizedProgress,
  type NormalizedProgress,
} from "./branded";
import {
  ensures,
  isFiniteNumber,
  isNonNegativeFinite,
  isPositiveFinite,
  isUnitInterval,
  requires,
} from "./contract";

export type NordWaveGroup = "polar" | "snow" | "frost" | "aurora";

export type NordWaveProfile = {
  group: NordWaveGroup;
  amplitude: number;
  waveSpeed: number;
  spatialFreq: number;
  ribbonDecay: number;
  swatchWaveSpeed: number;
  swatchLift: number;
  springStiffness: number;
  springDamping: number;
  harmonicMix: number;
};

export type NordWavePulse = {
  /** Origin X normalized across the swatch grid [0, 1]. */
  gridX: NormalizedProgress;
  /** Origin Y normalized across the swatch grid [0, 1]. */
  gridY: NormalizedProgress;
  /** Origin X normalized across the ribbon width [0, 1]. */
  ribbonX: NormalizedProgress;
  colorHex: string;
  profile: NordWaveProfile;
  age: number;
  strength: number;
};

type SwatchSpringState = {
  x: number;
  y: number;
  vy: number;
  scale: number;
  vScale: number;
  crestGlow: number;
  crestColor: string;
};

export type NordSimulationState = {
  time: number;
  pulses: NordWavePulse[];
  swatches: SwatchSpringState[];
  primaryColor: string;
  secondaryColor: string;
  targetPrimaryColor: string;
  targetSecondaryColor: string;
  colorBlend: number;
};

export type SwatchTargetInput = {
  normX: number;
  normY: number;
  hovered: boolean;
  pressed: boolean;
};

const NORD_GROUP_MAP: Record<string, NordWaveGroup> = {
  [nordPalette[0]]: "polar",
  [nordPalette[1]]: "polar",
  [nordPalette[2]]: "polar",
  [nordPalette[3]]: "polar",
  [nordPalette[4]]: "snow",
  [nordPalette[5]]: "snow",
  [nordPalette[6]]: "snow",
  [nordPalette[7]]: "frost",
  [nordPalette[8]]: "frost",
  [nordPalette[9]]: "frost",
  [nordPalette[10]]: "frost",
  [nordPalette[11]]: "aurora",
  [nordPalette[12]]: "aurora",
  [nordPalette[13]]: "aurora",
  [nordPalette[14]]: "aurora",
  [nordPalette[15]]: "aurora",
};

const WAVE_PROFILES: Record<NordWaveGroup, NordWaveProfile> = {
  polar: {
    group: "polar",
    amplitude: 15,
    waveSpeed: 0.92,
    spatialFreq: 2.0,
    ribbonDecay: 0.95,
    swatchWaveSpeed: 2.1,
    swatchLift: 10.5,
    springStiffness: 240,
    springDamping: 14,
    harmonicMix: 0.26,
  },
  snow: {
    group: "snow",
    amplitude: 12,
    waveSpeed: 1.48,
    spatialFreq: 3.35,
    ribbonDecay: 1.25,
    swatchWaveSpeed: 3.1,
    swatchLift: 9.5,
    springStiffness: 350,
    springDamping: 15.5,
    harmonicMix: 0.34,
  },
  frost: {
    group: "frost",
    amplitude: 14.5,
    waveSpeed: 1.2,
    spatialFreq: 2.65,
    ribbonDecay: 1.05,
    swatchWaveSpeed: 2.65,
    swatchLift: 11.2,
    springStiffness: 290,
    springDamping: 14,
    harmonicMix: 0.3,
  },
  aurora: {
    group: "aurora",
    amplitude: 16.5,
    waveSpeed: 1.32,
    spatialFreq: 2.4,
    ribbonDecay: 1.0,
    swatchWaveSpeed: 2.85,
    swatchLift: 12.2,
    springStiffness: 310,
    springDamping: 13.2,
    harmonicMix: 0.4,
  },
};

const MAX_ACTIVE_PULSES = 6;
const PULSE_LIFETIME_SEC = 2.6;
const HEX6_RE = /^#[0-9a-f]{6}$/i;

function clamp(value: number, min: number, max: number): number {
  if (!isFiniteNumber(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function getNordWaveGroup(hex: string): NordWaveGroup {
  const normalized = hex.trim().toLowerCase();
  if (normalized in NORD_GROUP_MAP) return NORD_GROUP_MAP[normalized];
  const lum = getRelativeLuminance(normalized);
  if (lum < 0.09) return "polar";
  if (lum > 0.72) return "snow";
  return "frost";
}

export function getNordWaveProfile(hex: string): NordWaveProfile {
  return WAVE_PROFILES[getNordWaveGroup(hex)];
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return [136, 192, 208];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toByte = (v: number) =>
    Math.round(clamp(v, 0, 255))
      .toString(16)
      .padStart(2, "0");
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

export function lerpHexColor(
  fromHex: string,
  toHex: string,
  t: number
): string {
  const mix = clampNormalizedProgress(t);
  const [r1, g1, b1] = parseHexRgb(fromHex);
  const [r2, g2, b2] = parseHexRgb(toHex);
  const result = rgbToHex(
    r1 + (r2 - r1) * mix,
    g1 + (g2 - g1) * mix,
    b1 + (b2 - b1) * mix
  );
  ensures(
    HEX6_RE.test(result),
    `lerpHexColor must emit #rrggbb hex string, got ${result}`
  );
  return result;
}

export function getRelativeLuminance(hex: string): NormalizedProgress {
  const toLinear = (c: number) => {
    const srgb = c / 255;
    return srgb <= 0.03928
      ? srgb / 12.92
      : Math.pow((srgb + 0.055) / 1.055, 2.4);
  };
  const [r, g, b] = parseHexRgb(hex);
  const luminance =
    0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  ensures(
    isUnitInterval(luminance),
    `getRelativeLuminance must stay within [0, 1], got ${luminance}`
  );
  return asNormalizedProgress(luminance);
}

/**
 * Ensures wave crest lines keep clean contrast against light Snow Storm
 * and dark Polar Night card surfaces while preserving the clicked Nord hue.
 */
export function computeWaveStrokeColor(hex: string, isDark: boolean): string {
  const lum = getRelativeLuminance(hex);
  let out: string;
  if (!isDark && lum > 0.56) {
    const anchor = lum > 0.75 ? nordPalette[3] : nordPalette[10];
    out = lerpHexColor(hex, anchor, lum > 0.75 ? 0.36 : 0.28);
  } else if (isDark && lum < 0.08) {
    out = lerpHexColor(hex, nordPalette[9], 0.38);
  } else {
    out = lerpHexColor(hex, hex, 1);
  }
  ensures(HEX6_RE.test(out), "computeWaveStrokeColor must emit valid 6-hex");
  return out;
}

export function createNordSimulation(
  swatchCount: number,
  initialColor: string = nordPalette[8],
  secondaryColor: string = nordPalette[10]
): NordSimulationState {
  requires(
    Number.isInteger(swatchCount) && swatchCount >= 0,
    `createNordSimulation requires non-negative integer swatchCount, got ${swatchCount}`
  );
  const swatches: SwatchSpringState[] = Array.from(
    { length: swatchCount },
    () => ({
      x: asPixels(0),
      y: asPixels(0),
      vy: 0,
      scale: asClampedScale(1),
      vScale: 0,
      crestGlow: asNormalizedProgress(0),
      crestColor: initialColor,
    })
  );

  return {
    time: 0,
    pulses: [],
    swatches,
    primaryColor: initialColor,
    secondaryColor,
    targetPrimaryColor: initialColor,
    targetSecondaryColor: secondaryColor,
    colorBlend: 1,
  };
}

export function triggerNordWavePulse(
  state: NordSimulationState,
  originIndex: number,
  coords: { gridX: number; gridY: number; ribbonX: number },
  colorHex: string
): void {
  requires(
    Number.isInteger(originIndex) &&
      originIndex >= 0 &&
      isFiniteNumber(coords.gridX) &&
      isFiniteNumber(coords.gridY) &&
      isFiniteNumber(coords.ribbonX),
    "triggerNordWavePulse requires valid swatch index and finite coordinates"
  );
  const profile = getNordWaveProfile(colorHex);
  const pulse: NordWavePulse = {
    gridX: clampNormalizedProgress(coords.gridX),
    gridY: clampNormalizedProgress(coords.gridY),
    ribbonX: clampNormalizedProgress(coords.ribbonX),
    colorHex,
    profile,
    age: 0,
    strength: 1,
  };

  if (state.pulses.length >= MAX_ACTIVE_PULSES) {
    state.pulses.shift();
  }
  state.pulses.push(pulse);

  // Give clicked swatch an immediate tactile press kick so it rebounds crisply.
  const targetSwatch = state.swatches[originIndex];
  if (targetSwatch) {
    targetSwatch.vy += 65;
    targetSwatch.vScale -= 1.45;
    targetSwatch.crestGlow = 1;
    targetSwatch.crestColor = colorHex;
  }

  // Smoothly crossfade primary wave hue while sliding the old color into the echo layer.
  state.secondaryColor = lerpHexColor(
    state.secondaryColor,
    state.primaryColor,
    state.colorBlend
  );
  state.primaryColor = lerpHexColor(
    state.primaryColor,
    state.targetPrimaryColor,
    state.colorBlend
  );
  state.targetSecondaryColor = state.primaryColor;
  state.targetPrimaryColor = colorHex;
  state.colorBlend = 0;

  ensures(
    state.pulses.length <= MAX_ACTIVE_PULSES && state.colorBlend === 0,
    "triggerNordWavePulse must enforce MAX_ACTIVE_PULSES cap and reset colorBlend"
  );
}

/**
 * Evaluates a pulse's raised-cosine + damped harmonic wave displacement
 * at a given distance and elapsed time.
 */
function samplePulseWave(
  distance: number,
  age: number,
  speed: number,
  decayRate: number,
  pulseWidth: number
): { crest: number; lift: number } {
  const radius = age * speed;
  const delta = distance - radius;
  const timeFade = Math.exp(-age * decayRate);
  if (timeFade < 0.01) return { crest: 0, lift: 0 };

  const band = delta / pulseWidth;
  if (Math.abs(band) > 1.35) return { crest: 0, lift: 0 };

  // Smooth Gaussian-bell wave crest with subtle trailing trough for fluid feel.
  const envelope = Math.exp(-(band * band) * 3.4);
  const trail = Math.cos(band * Math.PI * 0.95);
  return {
    crest: envelope * timeFade,
    lift: -envelope * trail * timeFade,
  };
}

function evaluateSwatchPulses(
  pulses: NordWavePulse[],
  target: SwatchTargetInput,
  fallbackColor: string
) {
  let waveY = 0;
  let waveScale = 0;
  let crestGlow = 0;
  let dominantGlow = 0;
  let dominantColor = fallbackColor;
  let weightSum = 0;
  let weightedStiff = 0;
  let weightedDamp = 0;

  for (const pulse of pulses) {
    const dx = target.normX - pulse.gridX;
    const dy = (target.normY - pulse.gridY) * 0.45;
    const { crest, lift } = samplePulseWave(
      Math.hypot(dx, dy),
      pulse.age,
      pulse.profile.swatchWaveSpeed,
      1.15,
      0.24
    );
    waveY += lift * pulse.profile.swatchLift * pulse.strength;
    waveScale += crest * 0.085 * pulse.strength;
    if (crest > dominantGlow) {
      dominantGlow = crest;
      dominantColor = pulse.colorHex;
    }
    crestGlow = Math.max(crestGlow, crest * 0.9);
    const w = Math.max(0.05, crest);
    weightedStiff += pulse.profile.springStiffness * w;
    weightedDamp += pulse.profile.springDamping * w;
    weightSum += w;
  }

  return {
    waveY,
    waveScale,
    crestGlow,
    dominantColor,
    stiffness: weightSum > 0 ? weightedStiff / weightSum : 280,
    damping: weightSum > 0 ? weightedDamp / weightSum : 17,
  };
}

function integrateSwatchSpring(
  sw: SwatchSpringState,
  targetY: number,
  targetScale: number,
  stiffness: number,
  damping: number,
  dt: number
): void {
  // Sub-step spring integration for silky stability across refresh rates.
  const substeps = dt > 0 ? Math.max(1, Math.ceil(dt / (1 / 120))) : 0;
  const h = substeps > 0 ? dt / substeps : 0;
  for (let s = 0; s < substeps; s++) {
    sw.vy += (stiffness * (targetY - sw.y) - damping * sw.vy) * h;
    sw.y += sw.vy * h;

    sw.vScale +=
      (stiffness * 1.15 * (targetScale - sw.scale) -
        (damping + 2) * sw.vScale) *
      h;
    sw.scale += sw.vScale * h;
  }
}

function isSwatchSettled(
  sw: SwatchSpringState,
  target: SwatchTargetInput
): boolean {
  return (
    !target.hovered &&
    !target.pressed &&
    Math.abs(sw.y) < 0.04 &&
    Math.abs(sw.vy) < 0.15 &&
    Math.abs(sw.scale - 1) < 0.001 &&
    Math.abs(sw.vScale) < 0.01 &&
    sw.crestGlow < 0.01
  );
}

export function stepNordSimulation(
  state: NordSimulationState,
  targets: SwatchTargetInput[],
  dtSeconds: number
): { settled: boolean; displayPrimary: string; displaySecondary: string } {
  requires(
    isNonNegativeFinite(state.time) && isNonNegativeFinite(dtSeconds),
    "stepNordSimulation requires non-negative finite time and dtSeconds"
  );
  const dt = clamp(dtSeconds, 0, 0.05);
  state.time += dt;

  if (state.colorBlend < 1 && dt > 0) {
    state.colorBlend = clamp(state.colorBlend + dt * 4.5, 0, 1);
  }

  for (const pulse of state.pulses) {
    pulse.age += dt;
  }
  state.pulses = state.pulses.filter(p => p.age < PULSE_LIFETIME_SEC);

  let allSpringsAtRest = state.pulses.length === 0 && state.colorBlend >= 1;

  for (let i = 0; i < state.swatches.length; i++) {
    const sw = state.swatches[i];
    const target = targets[i] ?? {
      normX: i / Math.max(1, state.swatches.length - 1),
      normY: 0.5,
      hovered: false,
      pressed: false,
    };

    const wave = evaluateSwatchPulses(state.pulses, target, sw.crestColor);
    const interactionY = target.pressed ? 1.5 : target.hovered ? -2.5 : 0;
    const interactionScale = target.pressed ? 0.92 : target.hovered ? 1.035 : 1;

    integrateSwatchSpring(
      sw,
      wave.waveY + interactionY,
      clamp(interactionScale + wave.waveScale, 0.88, 1.14),
      wave.stiffness,
      wave.damping,
      dt
    );

    sw.crestGlow = clampNormalizedProgress(wave.crestGlow);
    sw.crestColor = wave.dominantColor;

    if (isSwatchSettled(sw, target)) {
      sw.y = 0;
      sw.vy = 0;
      sw.scale = 1;
      sw.vScale = 0;
      sw.crestGlow = 0;
    } else {
      allSpringsAtRest = false;
    }

    ensures(
      isFiniteNumber(sw.y) &&
        isPositiveFinite(sw.scale) &&
        isUnitInterval(sw.crestGlow),
      "stepNordSimulation swatch state must stay finite, positive scale, and [0, 1] crestGlow"
    );
  }

  const displayPrimary = lerpHexColor(
    state.primaryColor,
    state.targetPrimaryColor,
    state.colorBlend
  );
  const displaySecondary = lerpHexColor(
    state.secondaryColor,
    state.targetSecondaryColor,
    state.colorBlend
  );

  return {
    settled: allSpringsAtRest,
    displayPrimary,
    displaySecondary,
  };
}

export type NordRibbonPaths = {
  frontStrokePath: string;
  frontFillPath: string;
  backStrokePath: string;
  backFillPath: string;
  energy: NormalizedProgress;
};

/**
 * Generates dual-layer smooth SVG wave paths driven by active pulse wave packets
 * radiating outward from each clicked swatch's horizontal position.
 */
export function buildNordRibbonPaths(opts: {
  width: number;
  height: number;
  time: number;
  pulses: NordWavePulse[];
  active: boolean;
  step?: number;
}): NordRibbonPaths {
  const { width, height, time, pulses, active, step = 6 } = opts;
  requires(
    isFiniteNumber(time) && isPositiveFinite(step),
    "buildNordRibbonPaths requires finite time and positive sample step"
  );
  if (
    !isFiniteNumber(width) ||
    !isFiniteNumber(height) ||
    width <= 8 ||
    height <= 8
  ) {
    return {
      frontStrokePath: "",
      frontFillPath: "",
      backStrokePath: "",
      backFillPath: "",
      energy: asNormalizedProgress(0),
    };
  }

  const baseY = height * 0.56;
  const ambientAmp = active ? 2.6 : 1.8;
  const frontPoints: Array<[number, number]> = [];
  const backPoints: Array<[number, number]> = [];
  let maxEnergy = 0;

  const evalDisplacement = (u: number, layer: "front" | "back"): number => {
    const carrierPhase = time * (layer === "front" ? 2.1 : 1.55);
    const carrier =
      Math.sin(u * Math.PI * (layer === "front" ? 3.2 : 2.3) - carrierPhase) *
      ambientAmp;

    let pulseDisp = 0;
    for (const p of pulses) {
      const fade = Math.exp(-p.age * p.profile.ribbonDecay);
      if (fade < 0.01) continue;

      const travel = p.age * p.profile.waveSpeed * 0.68;
      // Superpose left & right traveling wave packets with gentle soft-wall bounce.
      const leftPos = Math.abs(p.ribbonX - travel);
      const rightPos = 1 - Math.abs(1 - (p.ribbonX + travel));
      const dLeft = u - leftPos;
      const dRight = u - rightPos;
      const envLeft = Math.exp(-(dLeft * dLeft) * 34);
      const envRight = Math.exp(-(dRight * dRight) * 34);
      const freq = p.profile.spatialFreq * Math.PI * 2;
      const layerShift = layer === "front" ? 0 : 1.25;
      const ampScale = layer === "front" ? 1 : 0.72;

      const oscLeft = Math.sin(dLeft * freq - p.age * 7.5 + layerShift);
      const oscRight = Math.sin(dRight * freq + p.age * 7.5 + layerShift);

      // Subtle standing ripple near origin on initial impact + harmonic overtone.
      const originDist = u - p.ribbonX;
      const originEnv =
        Math.exp(-(originDist * originDist) * 42) * Math.exp(-p.age * 2.6);
      const originPulse =
        Math.cos(p.age * 9.5 + layerShift) * originEnv * p.profile.harmonicMix;

      const wave =
        ((envLeft * oscLeft + envRight * oscRight) * 0.65 + originPulse) *
        p.profile.amplitude *
        ampScale *
        fade *
        p.strength;

      pulseDisp += wave;
      maxEnergy = Math.max(maxEnergy, fade * (envLeft + envRight + originEnv));
    }

    return clamp(carrier + pulseDisp, -(height * 0.44), height * 0.36);
  };

  const sampleCount = Math.max(12, Math.ceil(width / step));
  for (let i = 0; i <= sampleCount; i++) {
    const u = i / sampleCount;
    const x = u * width;
    const yf = clamp(baseY - evalDisplacement(u, "front"), 3, height - 3);
    const yb = clamp(baseY + 2 - evalDisplacement(u, "back"), 3, height - 3);
    frontPoints.push([x, yf]);
    backPoints.push([x, yb]);
  }

  const toLine = (pts: Array<[number, number]>) =>
    pts
      .map(
        ([x, y], idx) =>
          `${idx === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`
      )
      .join(" ");

  const frontStrokePath = toLine(frontPoints);
  const backStrokePath = toLine(backPoints);
  const frontFillPath = `${frontStrokePath} L ${width.toFixed(1)} ${height.toFixed(1)} L 0 ${height.toFixed(1)} Z`;
  const backFillPath = `${backStrokePath} L ${width.toFixed(1)} ${height.toFixed(1)} L 0 ${height.toFixed(1)} Z`;
  const energy = clampNormalizedProgress(maxEnergy);

  ensures(
    isUnitInterval(energy),
    "buildNordRibbonPaths energy must stay within [0, 1]"
  );
  return {
    frontStrokePath,
    frontFillPath,
    backStrokePath,
    backFillPath,
    energy,
  };
}
