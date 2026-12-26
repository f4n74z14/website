import { ensures, isFiniteNumber, requires } from "./contract";

type ScheduledTask = {
  id: number;
  atMs: number;
  run: () => void;
};

export type VirtualClock = {
  now: () => number;
  pendingCount: () => number;
  schedule: (delayMs: number, run: () => void) => void;
  scheduleAt: (atMs: number, run: () => void) => void;
  flushDue: (upToMs?: number, onAfterTask?: () => void) => number;
  advanceBy: (deltaMs: number, onAfterTask?: () => void) => number;
  advanceTo: (targetMs: number, onAfterTask?: () => void) => number;
  flushAll: (onAfterTask?: () => void) => number;
};

export function createVirtualClock(startMs = 0): VirtualClock {
  requires(isFiniteNumber(startMs), "VirtualClock startMs must be finite");
  let currentMs = startMs;
  let nextId = 0;
  const queue: ScheduledTask[] = [];

  const sortQueue = () => {
    queue.sort((a, b) => a.atMs - b.atMs || a.id - b.id);
  };

  const flushDue = (upToMs = currentMs, onAfterTask?: () => void): number => {
    requires(
      isFiniteNumber(upToMs) && upToMs >= currentMs,
      `VirtualClock cannot move backwards (${upToMs} < ${currentMs})`
    );
    let executed = 0;
    while (queue.length > 0) {
      sortQueue();
      const next = queue[0];
      if (!next || next.atMs > upToMs) break;
      queue.shift();
      currentMs = Math.max(currentMs, next.atMs);
      next.run();
      onAfterTask?.();
      executed += 1;
    }
    currentMs = upToMs;
    ensures(
      isFiniteNumber(currentMs),
      "VirtualClock time must stay finite after flush"
    );
    return executed;
  };

  return {
    now: () => currentMs,
    pendingCount: () => queue.length,
    schedule(delayMs, run) {
      requires(
        isFiniteNumber(delayMs) && delayMs >= 0,
        `VirtualClock delayMs must be finite and >= 0, got ${delayMs}`
      );
      queue.push({ id: nextId++, atMs: currentMs + delayMs, run });
    },
    scheduleAt(atMs, run) {
      requires(isFiniteNumber(atMs), "VirtualClock atMs must be finite");
      queue.push({ id: nextId++, atMs, run });
    },
    flushDue,
    advanceBy(deltaMs, onAfterTask) {
      requires(
        isFiniteNumber(deltaMs) && deltaMs >= 0,
        `VirtualClock deltaMs must be finite and >= 0, got ${deltaMs}`
      );
      return flushDue(currentMs + deltaMs, onAfterTask);
    },
    advanceTo(targetMs, onAfterTask) {
      return flushDue(targetMs, onAfterTask);
    },
    flushAll(onAfterTask) {
      let total = 0;
      while (queue.length > 0) {
        sortQueue();
        const next = queue[0];
        if (!next) break;
        total += flushDue(Math.max(currentMs, next.atMs), onAfterTask);
      }
      return total;
    },
  };
}

export type SeededPrng = {
  readonly seed: number;
  next: () => number;
  nextInt: (minInclusive: number, maxInclusive: number) => number;
  pick: <T>(items: readonly T[]) => T;
};

/**
 * Deterministic Mulberry32 PRNG for reproducible DST boundary-frame schedules.
 */
export function createSeededPrng(seed: number): SeededPrng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    seed: seed >>> 0,
    next,
    nextInt(minInclusive, maxInclusive) {
      requires(
        Number.isInteger(minInclusive) &&
          Number.isInteger(maxInclusive) &&
          maxInclusive >= minInclusive,
        `Invalid integer bounds [${minInclusive}, ${maxInclusive}]`
      );
      return (
        minInclusive + Math.floor(next() * (maxInclusive - minInclusive + 1))
      );
    },
    pick(items) {
      requires(items.length > 0, "Cannot pick from an empty array");
      return items[Math.floor(next() * items.length)]!;
    },
  };
}

export type TraceStep = {
  event: string;
  to: string;
};

export function formatFsmTrace(
  initialState: string,
  steps: readonly TraceStep[]
): string {
  if (steps.length === 0) return initialState;
  const tail = steps.map(s => `-[${s.event}]-> ${s.to}`).join(" ");
  return `${initialState} ${tail}`;
}
