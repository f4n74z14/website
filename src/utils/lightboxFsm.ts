import { ensures } from "./contract";

type LightboxPhase =
  | "CLOSED"
  | "OPENING"
  | "OPEN"
  | "PANNING"
  | "SWIPING"
  | "PINCHING"
  | "CLOSING";

export type LightboxEvent =
  | "OPEN_START"
  | "OPEN_COMMIT"
  | "PAN_START"
  | "SWIPE_START"
  | "PINCH_START"
  | "GESTURE_END"
  | "CLOSE_START"
  | "CLOSE_COMMIT"
  | "FORCE_CLOSE";

const LIGHTBOX_TRANSITIONS: Readonly<
  Record<LightboxPhase, Readonly<Partial<Record<LightboxEvent, LightboxPhase>>>>
> = {
  CLOSED: {
    OPEN_START: "OPENING",
    FORCE_CLOSE: "CLOSED",
  },
  OPENING: {
    OPEN_COMMIT: "OPEN",
    PAN_START: "PANNING",
    SWIPE_START: "SWIPING",
    PINCH_START: "PINCHING",
    CLOSE_START: "CLOSING",
    FORCE_CLOSE: "CLOSED",
  },
  OPEN: {
    PAN_START: "PANNING",
    SWIPE_START: "SWIPING",
    PINCH_START: "PINCHING",
    CLOSE_START: "CLOSING",
    FORCE_CLOSE: "CLOSED",
  },
  PANNING: {
    PINCH_START: "PINCHING",
    GESTURE_END: "OPEN",
    CLOSE_START: "CLOSING",
    FORCE_CLOSE: "CLOSED",
  },
  SWIPING: {
    PINCH_START: "PINCHING",
    GESTURE_END: "OPEN",
    CLOSE_START: "CLOSING",
    FORCE_CLOSE: "CLOSED",
  },
  PINCHING: {
    GESTURE_END: "OPEN",
    CLOSE_START: "CLOSING",
    FORCE_CLOSE: "CLOSED",
  },
  CLOSING: {
    CLOSE_COMMIT: "CLOSED",
    FORCE_CLOSE: "CLOSED",
  },
};

export type LightboxFsm = {
  getPhase: () => LightboxPhase;
  getGeneration: () => number;
  isCurrent: (generation: number) => boolean;
  isClosing: () => boolean;
  isPanning: () => boolean;
  isSwiping: () => boolean;
  isActive: () => boolean;
  transition: (
    event: LightboxEvent,
    expectedGeneration?: number
  ) => { phase: LightboxPhase; generation: number; accepted: boolean };
};

export function createLightboxFsm(): LightboxFsm {
  let phase: LightboxPhase = "CLOSED";
  let generation = 0;

  return {
    getPhase: () => phase,
    getGeneration: () => generation,
    isCurrent: gen => gen === generation,
    isClosing: () => phase === "CLOSING",
    isPanning: () => phase === "PANNING",
    isSwiping: () => phase === "SWIPING",
    isActive: () => phase !== "CLOSED" && phase !== "CLOSING",
    transition(event, expectedGeneration) {
      if (
        expectedGeneration !== undefined &&
        expectedGeneration !== generation
      ) {
        return { phase, generation, accepted: false };
      }

      const next = LIGHTBOX_TRANSITIONS[phase][event];
      if (!next) {
        return { phase, generation, accepted: false };
      }

      if (
        event === "OPEN_START" ||
        event === "CLOSE_START" ||
        event === "FORCE_CLOSE"
      ) {
        generation += 1;
      }
      phase = next;
      ensures(generation >= 0, "Lightbox generation must be non-negative");
      return { phase, generation, accepted: true };
    },
  };
}
