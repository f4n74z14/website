import { asMilliseconds } from "./branded";
import { ensures, requires } from "./contract";

type StreakPhase = "IDLE" | "BUILDING" | "SPARKLING" | "LOCKED" | "COOLDOWN";

export type StreakConfig = {
  sparkleStart: number;
  limitClicks: number;
  clickWindowMs: number;
  cooldownMs: number;
};

type StreakClickOutcome = {
  phase: StreakPhase;
  clickCount: number;
  generation: number;
  ignored: boolean;
  shouldScheduleRedirect: boolean;
  sparkleIntensity: number;
  triggeredLimit: boolean;
};

export type StreakFsm = {
  getPhase: () => StreakPhase;
  getCount: () => number;
  getGeneration: () => number;
  isCurrent: (generation: number) => boolean;
  isLocked: () => boolean;
  registerClick: (nowMs: number) => StreakClickOutcome;
  finishSequence: (nowMs: number, expectedGeneration?: number) => boolean;
  resetStreak: () => void;
  forceIdle: () => void;
};

export function createStreakFsm(config: StreakConfig): StreakFsm {
  requires(config.sparkleStart >= 2, "sparkleStart must be at least 2");
  requires(
    config.limitClicks > config.sparkleStart,
    "limitClicks must exceed sparkleStart"
  );
  requires(config.clickWindowMs > 0, "clickWindowMs must be positive");
  requires(config.cooldownMs >= 0, "cooldownMs must be non-negative");
  const clickWindowMs = asMilliseconds(config.clickWindowMs);
  const cooldownMs = asMilliseconds(config.cooldownMs);

  let phase: StreakPhase = "IDLE";
  let clickCount = 0;
  let lastClickAt = -Infinity;
  let cooldownUntil = -Infinity;
  let generation = 0;

  const resetToIdle = () => {
    phase = "IDLE";
    clickCount = 0;
    lastClickAt = -Infinity;
    generation += 1;
  };

  return {
    getPhase: () => phase,
    getCount: () => clickCount,
    getGeneration: () => generation,
    isCurrent: gen => gen === generation,
    isLocked: () =>
      phase === "SPARKLING" || phase === "LOCKED" || phase === "COOLDOWN",
    registerClick(nowMs) {
      if (phase === "LOCKED") {
        return {
          phase,
          clickCount,
          generation,
          ignored: true,
          shouldScheduleRedirect: false,
          sparkleIntensity: 0,
          triggeredLimit: false,
        };
      }

      if (phase === "COOLDOWN") {
        if (nowMs < cooldownUntil) {
          return {
            phase,
            clickCount,
            generation,
            ignored: true,
            shouldScheduleRedirect: false,
            sparkleIntensity: 0,
            triggeredLimit: false,
          };
        }
        resetToIdle();
      }

      const withinWindow = nowMs - lastClickAt <= clickWindowMs;
      clickCount = withinWindow ? clickCount + 1 : 1;
      lastClickAt = nowMs;
      generation += 1;

      let shouldScheduleRedirect = false;
      let sparkleIntensity = 0;
      let triggeredLimit = false;

      if (clickCount >= config.limitClicks) {
        phase = "LOCKED";
        triggeredLimit = true;
      } else if (clickCount >= config.sparkleStart) {
        phase = "SPARKLING";
        sparkleIntensity = clickCount - config.sparkleStart + 1;
      } else {
        phase = "BUILDING";
        shouldScheduleRedirect = true;
      }

      ensures(clickCount >= 1, "Registered click must yield positive count");
      return {
        phase,
        clickCount,
        generation,
        ignored: false,
        shouldScheduleRedirect,
        sparkleIntensity,
        triggeredLimit,
      };
    },
    finishSequence(nowMs, expectedGeneration) {
      if (
        expectedGeneration !== undefined &&
        expectedGeneration !== generation
      ) {
        return false;
      }
      if (phase !== "LOCKED") return false;
      phase = "COOLDOWN";
      clickCount = 0;
      lastClickAt = -Infinity;
      cooldownUntil = nowMs + cooldownMs;
      generation += 1;
      return true;
    },
    resetStreak() {
      if (phase === "LOCKED" || phase === "COOLDOWN") return;
      resetToIdle();
    },
    forceIdle() {
      cooldownUntil = -Infinity;
      resetToIdle();
    },
  };
}
