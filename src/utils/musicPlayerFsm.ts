import { ensures, requires } from "./contract";

export type PlaybackUiState =
  | "idle"
  | "loading"
  | "playing"
  | "paused"
  | "error";

export type PlaybackPhase =
  | "IDLE"
  | "RESOLVING"
  | "BUFFERING"
  | "PLAYING"
  | "PAUSED"
  | "FADING_OUT"
  | "ERROR";

export type PlaybackEvent =
  | "LOAD_START"
  | "STREAM_START"
  | "PLAYING"
  | "CAN_PLAY"
  | "WAIT_BUFFER"
  | "PAUSE"
  | "FADE_OUT_START"
  | "FADE_OUT_DONE"
  | "ENDED"
  | "ERROR"
  | "RESET";

type SeekbarPhase = "IDLE" | "PENDING_TAP" | "DRAGGING" | "SPRINGING";
export type SeekbarEvent =
  | "POINTER_DOWN"
  | "DRAG_START"
  | "COMMIT_TAP"
  | "COMMIT_DRAG"
  | "SPRING_SETTLED"
  | "CANCEL";

export type PlaybackFsm = {
  getPhase: () => PlaybackPhase;
  getGeneration: () => number;
  isCurrent: (generation: number) => boolean;
  isBusy: () => boolean;
  isResolving: () => boolean;
  isBuffering: () => boolean;
  isFadingOut: () => boolean;
  hasError: () => boolean;
  deriveUiState: (audio: {
    paused: boolean;
    ended: boolean;
    hasSrc: boolean;
  }) => PlaybackUiState;
  nextGeneration: () => number;
  transition: (
    event: PlaybackEvent,
    expectedGeneration?: number
  ) => { phase: PlaybackPhase; generation: number; accepted: boolean };
};

export type SeekbarFsm = {
  getPhase: () => SeekbarPhase;
  getGeneration: () => number;
  isCurrent: (generation: number) => boolean;
  isPointerActive: () => boolean;
  isDragging: () => boolean;
  isSpringing: () => boolean;
  transition: (
    event: SeekbarEvent,
    expectedGeneration?: number
  ) => { phase: SeekbarPhase; generation: number; accepted: boolean };
};

const PLAYBACK_TRANSITIONS: Readonly<
  Record<PlaybackPhase, Readonly<Partial<Record<PlaybackEvent, PlaybackPhase>>>>
> = {
  IDLE: {
    LOAD_START: "RESOLVING",
    STREAM_START: "BUFFERING",
    RESET: "IDLE",
  },
  RESOLVING: {
    LOAD_START: "RESOLVING",
    STREAM_START: "BUFFERING",
    ERROR: "ERROR",
    RESET: "IDLE",
  },
  BUFFERING: {
    LOAD_START: "RESOLVING",
    STREAM_START: "BUFFERING",
    PLAYING: "PLAYING",
    CAN_PLAY: "PAUSED",
    WAIT_BUFFER: "BUFFERING",
    PAUSE: "PAUSED",
    FADE_OUT_START: "FADING_OUT",
    ERROR: "ERROR",
    RESET: "IDLE",
  },
  PLAYING: {
    LOAD_START: "RESOLVING",
    STREAM_START: "BUFFERING",
    PLAYING: "PLAYING",
    CAN_PLAY: "PLAYING",
    WAIT_BUFFER: "BUFFERING",
    PAUSE: "PAUSED",
    FADE_OUT_START: "FADING_OUT",
    ENDED: "PAUSED",
    ERROR: "ERROR",
    RESET: "IDLE",
  },
  PAUSED: {
    LOAD_START: "RESOLVING",
    STREAM_START: "BUFFERING",
    PLAYING: "PLAYING",
    CAN_PLAY: "PAUSED",
    WAIT_BUFFER: "BUFFERING",
    FADE_OUT_START: "FADING_OUT",
    ENDED: "PAUSED",
    ERROR: "ERROR",
    RESET: "IDLE",
  },
  FADING_OUT: {
    LOAD_START: "RESOLVING",
    STREAM_START: "BUFFERING",
    FADE_OUT_DONE: "PAUSED",
    PLAYING: "PLAYING",
    PAUSE: "PAUSED",
    ERROR: "ERROR",
    RESET: "IDLE",
  },
  ERROR: {
    LOAD_START: "RESOLVING",
    STREAM_START: "BUFFERING",
    RESET: "IDLE",
  },
};

const SEEKBAR_TRANSITIONS: Readonly<
  Record<SeekbarPhase, Readonly<Partial<Record<SeekbarEvent, SeekbarPhase>>>>
> = {
  IDLE: {
    POINTER_DOWN: "PENDING_TAP",
    COMMIT_TAP: "SPRINGING",
    CANCEL: "IDLE",
  },
  PENDING_TAP: {
    DRAG_START: "DRAGGING",
    COMMIT_TAP: "SPRINGING",
    COMMIT_DRAG: "IDLE",
    CANCEL: "IDLE",
  },
  DRAGGING: {
    DRAG_START: "DRAGGING",
    COMMIT_DRAG: "IDLE",
    CANCEL: "IDLE",
  },
  SPRINGING: {
    POINTER_DOWN: "PENDING_TAP",
    COMMIT_TAP: "SPRINGING",
    SPRING_SETTLED: "IDLE",
    CANCEL: "IDLE",
  },
};

export function derivePlaybackUiState(
  phase: PlaybackPhase,
  audio: { paused: boolean; ended: boolean; hasSrc: boolean }
): PlaybackUiState {
  if (phase === "ERROR") return "error";
  if (phase === "RESOLVING" || phase === "BUFFERING") return "loading";
  if (phase !== "FADING_OUT" && !audio.paused && !audio.ended) return "playing";
  if (audio.hasSrc) return "paused";
  return "idle";
}

export function createPlaybackFsm(): PlaybackFsm {
  let phase: PlaybackPhase = "IDLE";
  let generation = 0;

  return {
    getPhase: () => phase,
    getGeneration: () => generation,
    isCurrent: gen => gen === generation,
    isBusy: () => phase === "RESOLVING" || phase === "BUFFERING",
    isResolving: () => phase === "RESOLVING",
    isBuffering: () => phase === "BUFFERING",
    isFadingOut: () => phase === "FADING_OUT",
    hasError: () => phase === "ERROR",
    deriveUiState: audio => derivePlaybackUiState(phase, audio),
    nextGeneration: () => {
      generation += 1;
      ensures(generation > 0, "Playback generation must remain positive");
      return generation;
    },
    transition(event, expectedGeneration) {
      if (
        expectedGeneration !== undefined &&
        expectedGeneration !== generation
      ) {
        return { phase, generation, accepted: false };
      }

      const next = PLAYBACK_TRANSITIONS[phase][event];
      if (!next) {
        return { phase, generation, accepted: false };
      }

      if (event === "LOAD_START" || event === "RESET") {
        generation += 1;
      }

      phase = next;
      ensures(generation >= 0, "Playback generation must be non-negative");
      return { phase, generation, accepted: true };
    },
  };
}

export function createSeekbarFsm(): SeekbarFsm {
  let phase: SeekbarPhase = "IDLE";
  let generation = 0;

  return {
    getPhase: () => phase,
    getGeneration: () => generation,
    isCurrent: gen => gen === generation,
    isPointerActive: () => phase === "PENDING_TAP" || phase === "DRAGGING",
    isDragging: () => phase === "DRAGGING",
    isSpringing: () => phase === "SPRINGING",
    transition(event, expectedGeneration) {
      if (
        expectedGeneration !== undefined &&
        expectedGeneration !== generation
      ) {
        return { phase, generation, accepted: false };
      }

      const next = SEEKBAR_TRANSITIONS[phase][event];
      if (!next) {
        return { phase, generation, accepted: false };
      }

      if (next !== phase) {
        generation += 1;
      }
      phase = next;
      requires(generation >= 0, "Seekbar generation must be non-negative");
      return { phase, generation, accepted: true };
    },
  };
}
