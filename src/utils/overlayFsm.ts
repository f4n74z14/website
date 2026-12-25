import { ensures, invariant, requires } from "./contract";

export type OverlayState = "CLOSED" | "OPENING" | "OPEN" | "CLOSING";
export type OverlayEvent =
  | "OPEN_START"
  | "OPEN_COMMIT"
  | "CLOSE_START"
  | "CLOSE_COMMIT"
  | "FORCE_CLOSE"
  | "REOPEN_FROM_CLOSING";

type PressState = "IDLE" | "PRESSED" | "RELEASING";
export type PressEvent = "POINTER_DOWN" | "RELEASE" | "SETTLED" | "FORCE_IDLE";

type TransitionResult<S extends string> = {
  previous: S;
  state: S;
  generation: number;
  changed: boolean;
  accepted: boolean;
};

const OVERLAY_TRANSITIONS: Readonly<
  Record<OverlayState, Readonly<Partial<Record<OverlayEvent, OverlayState>>>>
> = {
  CLOSED: {
    OPEN_START: "OPENING",
    FORCE_CLOSE: "CLOSED",
  },
  OPENING: {
    OPEN_START: "OPENING",
    OPEN_COMMIT: "OPEN",
    CLOSE_START: "CLOSING",
    FORCE_CLOSE: "CLOSED",
  },
  OPEN: {
    OPEN_START: "OPENING",
    CLOSE_START: "CLOSING",
    FORCE_CLOSE: "CLOSED",
  },
  CLOSING: {
    OPEN_START: "OPENING",
    REOPEN_FROM_CLOSING: "OPENING",
    CLOSE_COMMIT: "CLOSED",
    FORCE_CLOSE: "CLOSED",
  },
};

const PRESS_TRANSITIONS: Readonly<
  Record<PressState, Readonly<Partial<Record<PressEvent, PressState>>>>
> = {
  IDLE: {
    POINTER_DOWN: "PRESSED",
    SETTLED: "IDLE",
    FORCE_IDLE: "IDLE",
  },
  PRESSED: {
    POINTER_DOWN: "PRESSED",
    RELEASE: "RELEASING",
    FORCE_IDLE: "IDLE",
  },
  RELEASING: {
    POINTER_DOWN: "PRESSED",
    RELEASE: "RELEASING",
    SETTLED: "IDLE",
    FORCE_IDLE: "IDLE",
  },
};

export type OverlayFsm = {
  readonly name: string;
  getState: () => OverlayState;
  getGeneration: () => number;
  isCurrent: (generation: number) => boolean;
  isOpenLike: () => boolean;
  isClosing: () => boolean;
  transition: (
    event: OverlayEvent,
    expectedGeneration?: number
  ) => TransitionResult<OverlayState>;
  nextGeneration: () => number;
};

export function createOverlayFsm(
  name: string,
  options?: { strict?: boolean }
): OverlayFsm {
  requires(name.trim().length > 0, "Overlay FSM name must be non-empty");
  const strict = options?.strict ?? false;

  let state: OverlayState = "CLOSED";
  let generation = 0;

  return {
    name,
    getState: () => state,
    getGeneration: () => generation,
    isCurrent: gen => gen === generation,
    isOpenLike: () => state === "OPENING" || state === "OPEN",
    isClosing: () => state === "CLOSING",
    nextGeneration: () => {
      generation += 1;
      ensures(generation > 0, `${name}: generation must remain monotonic`);
      return generation;
    },
    transition(event, expectedGeneration) {
      const previous = state;
      if (
        expectedGeneration !== undefined &&
        expectedGeneration !== generation
      ) {
        return {
          previous,
          state,
          generation,
          changed: false,
          accepted: false,
        };
      }

      const next = OVERLAY_TRANSITIONS[state][event];
      if (!next) {
        if (strict) {
          requires(
            false,
            `${name}: invalid overlay transition ${state} --${event}--> ?`
          );
        }
        return {
          previous,
          state,
          generation,
          changed: false,
          accepted: false,
        };
      }

      const bumpsGeneration =
        event === "OPEN_START" ||
        event === "REOPEN_FROM_CLOSING" ||
        event === "CLOSE_START" ||
        event === "FORCE_CLOSE";

      if (bumpsGeneration) {
        generation += 1;
      }

      state = next;
      invariant(
        state === "CLOSED" ||
          state === "OPENING" ||
          state === "OPEN" ||
          state === "CLOSING",
        `${name}: invalid overlay state ${state}`
      );
      return {
        previous,
        state,
        generation,
        changed: previous !== next,
        accepted: true,
      };
    },
  };
}

type TooltipOpenResult<T> = {
  handoffFrom: T | null;
  reopenedFromClosing: boolean;
  generation: number;
};

export type TooltipGroupFsm<T> = {
  getState: (item: T) => OverlayState;
  getGeneration: (item: T) => number;
  getActive: () => T | null;
  getOpenLikeItems: () => T[];
  isCurrent: (item: T, generation: number) => boolean;
  isOpenLike: (item: T) => boolean;
  isClosing: (item: T) => boolean;
  requestOpen: (item: T) => TooltipOpenResult<T>;
  commitOpen: (item: T, generation: number) => boolean;
  requestClose: (item: T) => { accepted: boolean; generation: number };
  commitClose: (item: T, generation: number) => boolean;
  forceClose: (item: T) => number;
  forceCloseAll: () => T[];
  assertInvariants: () => void;
};

/**
 * Coordinates a mutually exclusive group of tooltips under the single-active
 * invariant: at most one tooltip may be in OPENING or OPEN at any instant.
 */
export function createTooltipGroupFsm<T>(): TooltipGroupFsm<T> {
  const fsms = new Map<T, OverlayFsm>();
  let active: T | null = null;
  let seq = 0;

  const ensureFsm = (item: T): OverlayFsm => {
    let fsm = fsms.get(item);
    if (!fsm) {
      seq += 1;
      fsm = createOverlayFsm(`tooltip#${seq}`);
      fsms.set(item, fsm);
    }
    return fsm;
  };

  const getOpenLikeItems = (): T[] => {
    const items: T[] = [];
    for (const [item, fsm] of fsms) {
      if (fsm.isOpenLike()) items.push(item);
    }
    return items;
  };

  const assertInvariants = (): void => {
    const openLike = getOpenLikeItems();
    invariant(
      openLike.length <= 1,
      `Single-active-tooltip violated: ${openLike.length} active tooltips`
    );
    if (openLike.length === 1) {
      invariant(
        active === openLike[0],
        "Active tooltip pointer must match the sole OPENING/OPEN tooltip"
      );
    } else {
      invariant(
        active === null,
        "Active tooltip pointer must be null when no tooltip is OPENING/OPEN"
      );
    }
  };

  return {
    getState: item => fsms.get(item)?.getState() ?? "CLOSED",
    getGeneration: item => fsms.get(item)?.getGeneration() ?? 0,
    getActive: () => active,
    getOpenLikeItems,
    isCurrent: (item, generation) =>
      (fsms.get(item)?.getGeneration() ?? 0) === generation,
    isOpenLike: item => fsms.get(item)?.isOpenLike() ?? false,
    isClosing: item => fsms.get(item)?.isClosing() ?? false,
    requestOpen(item) {
      const fsm = ensureFsm(item);
      const reopenedFromClosing = fsm.isClosing();
      let handoffFrom: T | null = null;

      if (active !== null && active !== item) {
        handoffFrom = active;
        ensureFsm(handoffFrom).transition("FORCE_CLOSE");
        active = null;
      }

      const event: OverlayEvent = reopenedFromClosing
        ? "REOPEN_FROM_CLOSING"
        : "OPEN_START";
      const result = fsm.transition(event);
      active = item;
      assertInvariants();

      return {
        handoffFrom,
        reopenedFromClosing,
        generation: result.generation,
      };
    },
    commitOpen(item, generation) {
      const fsm = fsms.get(item);
      if (!fsm || !fsm.isCurrent(generation)) return false;
      const result = fsm.transition("OPEN_COMMIT", generation);
      if (result.accepted && active === item) {
        assertInvariants();
        return true;
      }
      return false;
    },
    requestClose(item) {
      const fsm = fsms.get(item);
      if (!fsm) return { accepted: false, generation: 0 };
      const result = fsm.transition("CLOSE_START");
      if (result.accepted && active === item) {
        active = null;
      }
      assertInvariants();
      return { accepted: result.accepted, generation: result.generation };
    },
    commitClose(item, generation) {
      const fsm = fsms.get(item);
      if (!fsm || !fsm.isCurrent(generation)) return false;
      const result = fsm.transition("CLOSE_COMMIT", generation);
      if (result.accepted && active === item) {
        active = null;
      }
      if (result.accepted) {
        fsms.delete(item);
      }
      assertInvariants();
      return result.accepted;
    },
    forceClose(item) {
      const fsm = fsms.get(item);
      if (!fsm) return 0;
      const result = fsm.transition("FORCE_CLOSE");
      if (active === item) {
        active = null;
      }
      fsms.delete(item);
      assertInvariants();
      return result.generation;
    },
    forceCloseAll() {
      const closed: T[] = [];
      for (const [item, fsm] of fsms) {
        if (fsm.getState() !== "CLOSED") {
          fsm.transition("FORCE_CLOSE");
          closed.push(item);
        }
      }
      fsms.clear();
      active = null;
      assertInvariants();
      return closed;
    },
    assertInvariants,
  };
}

export type PressFsm = {
  getState: () => PressState;
  getGeneration: () => number;
  isCurrent: (generation: number) => boolean;
  transition: (
    event: PressEvent,
    expectedGeneration?: number
  ) => TransitionResult<PressState>;
};

export function createPressFsm(): PressFsm {
  let state: PressState = "IDLE";
  let generation = 0;

  return {
    getState: () => state,
    getGeneration: () => generation,
    isCurrent: gen => gen === generation,
    transition(event, expectedGeneration) {
      const previous = state;
      if (
        expectedGeneration !== undefined &&
        expectedGeneration !== generation
      ) {
        return {
          previous,
          state,
          generation,
          changed: false,
          accepted: false,
        };
      }
      const next = PRESS_TRANSITIONS[state][event];
      if (!next) {
        return {
          previous,
          state,
          generation,
          changed: false,
          accepted: false,
        };
      }
      if (
        event === "POINTER_DOWN" ||
        event === "RELEASE" ||
        event === "FORCE_IDLE"
      ) {
        generation += 1;
      }
      state = next;
      invariant(
        state === "IDLE" || state === "PRESSED" || state === "RELEASING",
        `press: invalid state ${state}`
      );
      return {
        previous,
        state,
        generation,
        changed: previous !== next,
        accepted: true,
      };
    },
  };
}
