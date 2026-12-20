export const WAVE_AMPLITUDE = 3.1;
export const WAVE_STROKE_WIDTH = 2.8;
export const FLAT_STROKE_WIDTH = 4;
export const WAVE_SPEED_RAD_PER_SEC = (Math.PI * 2) / 1.15;

const SPRING_MAX_OVERSHOOT = 1.08;
const SPRING_RISE_STIFFNESS = 220;
const SPRING_RISE_DAMPING = 19;
const SPRING_SETTLE_STIFFNESS = 170;
const SPRING_SETTLE_DAMPING = 26;

export type WaveMorphState = {
  /** Normalized morph factor from flat line (0) to full wave (1), allowing slight overshoot. */
  morph: number;
  /** Current morph velocity in units per second for physical inertia. */
  velocity: number;
  /** Phase offset in radians for horizontal travel. */
  phase: number;
};

export type WavePathOptions = {
  /** Available width in CSS pixels from track start to the end of the active segment. */
  width: number;
  /** Phase offset in radians for horizontal scrolling. */
  phase: number;
  /** Peak vertical displacement from centerY in pixels. */
  amplitude?: number;
  /** Distance between wave crests in pixels. */
  wavelength?: number;
  /** Vertical midline inside the SVG viewport. */
  centerY?: number;
  /** Stroke width used to inset both rounded caps inside [0, width]. */
  strokeWidth?: number;
  /** Distance over which amplitude eases in/out at both ends. */
  taperLength?: number;
  /** Horizontal sampling step in pixels. */
  step?: number;
};

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * Maps normalized morph [0, 1] to stroke width so the paused line matches
 * the 4px inactive track and subtly thins as it lifts into a wave.
 */
export function getWaveStrokeWidth(
  morph: number,
  flatWidth = FLAT_STROKE_WIDTH,
  waveWidth = WAVE_STROKE_WIDTH
): number {
  const c = Math.max(0, Math.min(1, morph));
  return flatWidth + (waveWidth - flatWidth) * c;
}

/**
 * Advances amplitude morph and phase with a damped spring oscillator so
 * starting/stopping moves with real physical inertia and coasts cleanly to rest.
 */
export function stepWaveMorph(
  current: WaveMorphState,
  target: 0 | 1,
  dtSeconds: number
): { state: WaveMorphState; settled: boolean } {
  const dt = Number.isFinite(dtSeconds)
    ? Math.max(0, Math.min(0.1, dtSeconds))
    : 0;
  const stiffness =
    target === 1 ? SPRING_RISE_STIFFNESS : SPRING_SETTLE_STIFFNESS;
  const damping = target === 1 ? SPRING_RISE_DAMPING : SPRING_SETTLE_DAMPING;

  let morph = current.morph;
  let velocity = current.velocity;
  let phase = current.phase;

  // Sub-step integration so frame spikes stay numerically stable.
  const substeps = dt > 0 ? Math.max(1, Math.ceil(dt / (1 / 120))) : 0;
  const h = substeps > 0 ? dt / substeps : 0;

  for (let i = 0; i < substeps; i++) {
    const accel = stiffness * (target - morph) - damping * velocity;
    velocity += accel * h;
    morph += velocity * h;

    if (morph < 0) {
      morph = 0;
      velocity = 0;
    } else if (morph > SPRING_MAX_OVERSHOOT) {
      morph = SPRING_MAX_OVERSHOOT;
      velocity = Math.min(0, velocity);
    }

    phase =
      (phase + h * WAVE_SPEED_RAD_PER_SEC * Math.min(1, morph)) % (Math.PI * 2);
  }

  const nearTarget =
    Math.abs(target - morph) < 0.004 && Math.abs(velocity) < 0.02;
  if (nearTarget) {
    morph = target;
    velocity = 0;
  }

  return {
    state: { morph, velocity, phase },
    settled: target === 0 && morph === 0 && velocity === 0,
  };
}

/**
 * Generates a sine-wave SVG path whose stroke caps sit strictly inside
 * [strokeWidth / 2, width - strokeWidth / 2] and taper smoothly to centerY
 * so both ends stay cleanly rounded instead of clipped.
 */
export function buildWavePath({
  width,
  phase,
  amplitude = WAVE_AMPLITUDE,
  wavelength = 22,
  centerY = 6,
  strokeWidth = WAVE_STROKE_WIDTH,
  taperLength = 8,
  step = 1.5,
}: WavePathOptions): string {
  if (!Number.isFinite(width) || width < strokeWidth) return "";

  const r = strokeWidth / 2;
  const startX = r;
  const endX = width - r;
  const span = endX - startX;

  if (span <= 0.25) {
    return `M ${startX.toFixed(2)} ${centerY.toFixed(2)} L ${startX.toFixed(2)} ${centerY.toFixed(2)}`;
  }

  if (Math.abs(amplitude) < 0.01) {
    return `M ${startX.toFixed(2)} ${centerY.toFixed(2)} L ${endX.toFixed(2)} ${centerY.toFixed(2)}`;
  }

  const effectiveTaper = Math.min(taperLength, span * 0.45);
  const k = (Math.PI * 2) / wavelength;
  const points: string[] = [];

  const sample = (x: number): string => {
    const distStart = x - startX;
    const distEnd = endX - x;
    const envelope =
      effectiveTaper > 0
        ? smoothstep(distStart / effectiveTaper) *
          smoothstep(distEnd / effectiveTaper)
        : 1;
    const y = centerY - Math.sin(x * k + phase) * amplitude * envelope;
    return `${x.toFixed(2)} ${y.toFixed(2)}`;
  };

  points.push(`M ${sample(startX)}`);
  for (let x = startX + step; x < endX; x += step) {
    points.push(`L ${sample(x)}`);
  }
  points.push(`L ${sample(endX)}`);

  return points.join(" ");
}

export function getThumbGapMetrics(
  trackWidth: number,
  percentage: number,
  thumbHalfWidth = 2,
  gap = 4.5
): {
  activeWidth: number;
  inactiveLeft: number;
  inactiveWidth: number;
  thumbLeft: number;
} {
  if (!Number.isFinite(trackWidth) || trackWidth <= 0) {
    return {
      activeWidth: 0,
      inactiveLeft: 0,
      inactiveWidth: 0,
      thumbLeft: 0,
    };
  }

  const clampedPct = Number.isFinite(percentage)
    ? Math.max(0, Math.min(100, percentage))
    : 0;
  const usable = Math.max(0, trackWidth - thumbHalfWidth * 2);
  const thumbCenter = thumbHalfWidth + (clampedPct / 100) * usable;
  const thumbLeft = Math.max(0, thumbCenter - thumbHalfWidth);
  const activeWidth = Math.max(0, thumbCenter - thumbHalfWidth - gap);
  const inactiveLeft = Math.min(trackWidth, thumbCenter + thumbHalfWidth + gap);
  const inactiveWidth = Math.max(0, trackWidth - inactiveLeft);

  return { activeWidth, inactiveLeft, inactiveWidth, thumbLeft };
}

export type SeekMode = "track" | "scrub" | "jump";

export type SeekSpringState = {
  /** Current rendered progress percentage in [0, 100]. */
  position: number;
  /** Current velocity in percentage points per second. */
  velocity: number;
};

const SEEK_SPRING_CONFIG: Record<
  SeekMode,
  { stiffness: number; damping: number }
> = {
  // Subtle underdamped spring for tactile click-to-seek and keyboard steps.
  jump: { stiffness: 280, damping: 25 },
  // Near-critically damped tight tracking while pointer actively drags.
  scrub: { stiffness: 850, damping: 56 },
  // Critically damped micro-smoothing for continuous 60fps playback updates.
  track: { stiffness: 520, damping: 46 },
};

const SEEK_PHASE_GAIN = 0.008;
const SEEK_PHASE_MAX_RAD_PER_SEC = Math.PI * 0.8;

function clampPercent(value: number, fallback = 0): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(100, value));
}

/**
 * Advances seek position toward target percentage using a sub-stepped
 * damped spring oscillator tuned for playback tracking, scrubbing, or jumps.
 */
export function stepSeekProgress(
  current: SeekSpringState,
  target: number,
  dtSeconds: number,
  mode: SeekMode = "jump"
): { state: SeekSpringState; settled: boolean } {
  let position = clampPercent(current.position, 0);
  let velocity = Number.isFinite(current.velocity) ? current.velocity : 0;
  const clampedTarget = clampPercent(target, position);
  const dt = Number.isFinite(dtSeconds)
    ? Math.max(0, Math.min(0.1, dtSeconds))
    : 0;

  const { stiffness, damping } = SEEK_SPRING_CONFIG[mode];
  const substeps = dt > 0 ? Math.max(1, Math.ceil(dt / (1 / 120))) : 0;
  const h = substeps > 0 ? dt / substeps : 0;

  for (let i = 0; i < substeps; i++) {
    const accel = stiffness * (clampedTarget - position) - damping * velocity;
    velocity += accel * h;
    position += velocity * h;

    if (position < 0) {
      position = 0;
      velocity = Math.max(0, velocity);
    } else if (position > 100) {
      position = 100;
      velocity = Math.min(0, velocity);
    }
  }

  const nearTarget =
    Math.abs(clampedTarget - position) < 0.02 && Math.abs(velocity) < 0.15;
  if (nearTarget) {
    position = clampedTarget;
    velocity = 0;
  }

  return {
    state: { position, velocity },
    settled: nearTarget,
  };
}

/**
 * Converts instantaneous seek speed into a subtle positive phase boost so
 * scrubbing never cancels or freezes the active wave scroll animation.
 */
export function getSeekPhaseOffset(
  seekVelocity: number,
  dtSeconds: number
): number {
  if (
    !Number.isFinite(seekVelocity) ||
    !Number.isFinite(dtSeconds) ||
    dtSeconds <= 0
  ) {
    return 0;
  }
  const dt = Math.min(0.1, dtSeconds);
  const rate = Math.min(
    SEEK_PHASE_MAX_RAD_PER_SEC,
    Math.abs(seekVelocity) * SEEK_PHASE_GAIN
  );
  return rate * dt;
}

export const MIN_WAVE_START_WIDTH = 20;
export const MIN_WAVE_STOP_WIDTH = 15;
const MIN_WAVE_TAPER_WIDTH = 9;

/**
 * Starts waving once activeWidth reaches MIN_WAVE_START_WIDTH (~0.9 wavelength),
 * using hysteresis to prevent flicker around the threshold.
 */
export function shouldAnimateWave(
  activeWidth: number,
  isPlaying: boolean,
  currentlyWaving: boolean
): 0 | 1 {
  if (!isPlaying || !Number.isFinite(activeWidth) || activeWidth <= 0) {
    return 0;
  }
  const threshold = currentlyWaving
    ? MIN_WAVE_STOP_WIDTH
    : MIN_WAVE_START_WIDTH;
  return activeWidth >= threshold ? 1 : 0;
}

/**
 * Smoothly tapers residual spring amplitude down to zero on very short widths
 * so fast drags back to 0% stay crisp instead of bending a short stub.
 */
export function getWaveWidthFactor(activeWidth: number): number {
  if (!Number.isFinite(activeWidth) || activeWidth <= MIN_WAVE_TAPER_WIDTH) {
    return 0;
  }
  if (activeWidth >= MIN_WAVE_STOP_WIDTH) return 1;
  return smoothstep(
    (activeWidth - MIN_WAVE_TAPER_WIDTH) /
      (MIN_WAVE_STOP_WIDTH - MIN_WAVE_TAPER_WIDTH)
  );
}
