import { prefersReducedMotion, readCssDurationMs } from "@/utils/client";
import { SPRING_PRESETS, formatGpuTransform } from "@/utils/motion";
import {
  playGpuClose,
  playGpuSpring,
  readLiveVisualState,
  type GpuVisualState,
} from "@/scripts/motion";

export type PopoverVisualState = GpuVisualState;

export type PopoverMotionHandle = {
  kind: "enter" | "exit";
  getState: () => PopoverVisualState;
  cancel: (opts?: { preserveStyles?: boolean }) => void;
  flushExit?: () => void;
};

type MenuHost = HTMLElement & {
  isOpen?: boolean;
  show?: (trigger: HTMLElement) => Promise<void> | void;
  hide?: (restoreFocus?: boolean) => void;
  toggle?: (trigger: HTMLElement) => Promise<void> | void;
};

const RESTING_STATE: PopoverVisualState = { x: 0, y: 0, sx: 1, sy: 1, o: 1 };
const DEFAULT_EXIT_MS = 220;

const activeMotions = new WeakMap<HTMLElement, PopoverMotionHandle>();
const exitingMenus = new Set<MenuHost>();
const menuTriggers = new WeakMap<MenuHost, HTMLElement>();

let menuMotionPatched = false;
let isSwapping = false;

export function getSheetExitDurationMs(): number {
  return readCssDurationMs(
    "--duration-sheet-close",
    readCssDurationMs("--duration-spatial-exit", DEFAULT_EXIT_MS)
  );
}

function holdInlineState(el: HTMLElement, state: PopoverVisualState): void {
  el.style.transform = formatGpuTransform(state.x, state.y, state.sx, state.sy);
  el.style.opacity = Math.max(0, Math.min(1, state.o)).toFixed(3);
}

export function clearPopoverVisual(el: HTMLElement | null): void {
  if (!el) return;
  el.style.transform = "";
  el.style.transformOrigin = "";
  el.style.opacity = "";
  el.style.willChange = "";
  el.style.pointerEvents = "";
}

export function getPopoverMotionState(
  el: HTMLElement
): PopoverVisualState | null {
  return activeMotions.get(el)?.getState() ?? null;
}

export function isPopoverExiting(el: HTMLElement): boolean {
  return (
    activeMotions.get(el)?.kind === "exit" || el.dataset.exiting === "true"
  );
}

export function cancelPopoverMotion(
  el: HTMLElement,
  opts?: { preserveStyles?: boolean }
): void {
  const handle = activeMotions.get(el);
  if (handle) {
    handle.cancel(opts);
    return;
  }
  delete el.dataset.exiting;
  if (!opts?.preserveStyles) {
    clearPopoverVisual(el);
  }
}

export function flushPopoverExit(el: HTMLElement): boolean {
  const handle = activeMotions.get(el);
  if (handle?.flushExit) {
    handle.flushExit();
    return true;
  }
  return false;
}

export function animatePopoverEnter(
  el: HTMLElement,
  initial: PopoverVisualState,
  origin?: string
): void {
  cancelPopoverMotion(el);

  if (prefersReducedMotion()) {
    clearPopoverVisual(el);
    return;
  }

  let stopped = false;
  let anim: Animation | null = null;

  el.style.transform = "";
  el.style.opacity = "";
  el.style.willChange = "transform, opacity";
  if (origin) el.style.transformOrigin = origin;
  el.style.pointerEvents = "";

  const cleanup = (opts?: { preserveStyles?: boolean }) => {
    if (stopped) return;
    stopped = true;
    const snapshot = opts?.preserveStyles ? readLiveVisualState(el) : null;
    anim?.cancel();
    anim = null;
    if (activeMotions.get(el) === handle) {
      activeMotions.delete(el);
    }
    if (snapshot) {
      holdInlineState(el, snapshot);
    } else if (!opts?.preserveStyles) {
      clearPopoverVisual(el);
    }
  };

  const handle: PopoverMotionHandle = {
    kind: "enter",
    getState: () => readLiveVisualState(el),
    cancel: cleanup,
  };

  activeMotions.set(el, handle);
  anim = playGpuSpring(el, initial, RESTING_STATE, SPRING_PRESETS.spatialFast, {
    fill: "forwards",
    onFinished: () => {
      if (!stopped) cleanup();
    },
  });
}

export function animatePopoverExit(
  el: HTMLElement,
  target: { x?: number; y: number; sx: number; sy: number },
  onComplete: () => void,
  options?: {
    origin?: string;
    startState?: PopoverVisualState;
    durationMs?: number;
    onCleanup?: () => void;
  }
): void {
  // Sample live composited state strictly before cancelling any active animation.
  const prevState =
    options?.startState ??
    (activeMotions.has(el) ? readLiveVisualState(el) : { ...RESTING_STATE });
  cancelPopoverMotion(el, { preserveStyles: true });

  const durationMs = options?.durationMs ?? getSheetExitDurationMs();
  let stopped = false;
  let anim: Animation | null = null;

  el.dataset.exiting = "true";
  el.style.pointerEvents = "none";
  el.style.willChange = "transform, opacity";
  if (options?.origin) el.style.transformOrigin = options.origin;

  const cleanup = (opts?: { preserveStyles?: boolean }) => {
    if (stopped) return;
    stopped = true;
    const snapshot = opts?.preserveStyles ? readLiveVisualState(el) : null;
    anim?.cancel();
    anim = null;
    delete el.dataset.exiting;
    options?.onCleanup?.();
    if (activeMotions.get(el) === handle) {
      activeMotions.delete(el);
    }
    if (snapshot) {
      holdInlineState(el, snapshot);
    } else if (!opts?.preserveStyles) {
      clearPopoverVisual(el);
    }
  };

  const finish = () => {
    if (stopped) return;
    stopped = true;
    delete el.dataset.exiting;
    options?.onCleanup?.();
    if (activeMotions.get(el) === handle) {
      activeMotions.delete(el);
    }
    // Hide the popover while fill:forwards still holds opacity 0 to avoid a 1-frame flash.
    onComplete();
    anim?.cancel();
    anim = null;
    clearPopoverVisual(el);
  };

  const handle: PopoverMotionHandle = {
    kind: "exit",
    getState: () => readLiveVisualState(el),
    cancel: cleanup,
    flushExit: finish,
  };

  activeMotions.set(el, handle);

  if (prefersReducedMotion() || isSwapping) {
    finish();
    return;
  }

  el.style.transform = "";
  el.style.opacity = "";
  anim = playGpuClose(el, prevState, target, durationMs, {
    onFinished: () => {
      if (!stopped) finish();
    },
  });
}

function resolveMenuPlacement(
  menu: HTMLElement,
  trigger?: HTMLElement | null
): { isBelow: boolean; origin: string } {
  const isRtl = document.documentElement.dir === "rtl";
  if (!trigger) {
    return {
      isBelow: true,
      origin: isRtl ? "top left" : "top right",
    };
  }
  const menuRect = menu.getBoundingClientRect();
  const triggerRect = trigger.getBoundingClientRect();
  const isBelow =
    menuRect.top + menuRect.height / 2 >=
    triggerRect.top + triggerRect.height / 2;
  const alignRight =
    menuRect.left + menuRect.width / 2 <=
    triggerRect.left + triggerRect.width / 2;
  return {
    isBelow,
    origin: `${isBelow ? "top" : "bottom"} ${alignRight ? "right" : "left"}`,
  };
}

function flushAllExitingMenus(): void {
  for (const menu of [...exitingMenus]) {
    flushPopoverExit(menu);
  }
}

export function patchMenuMotion(): void {
  if (menuMotionPatched) return;
  const Ctor = customElements.get("m3e-menu") as
    | { prototype: MenuHost }
    | undefined;
  if (!Ctor) return;

  const proto = Ctor.prototype;
  const origShow = proto.show;
  const origHide = proto.hide;
  const origToggle = proto.toggle;
  if (
    typeof origShow !== "function" ||
    typeof origHide !== "function" ||
    typeof origToggle !== "function"
  ) {
    return;
  }

  menuMotionPatched = true;

  proto.show = async function (this: MenuHost, trigger: HTMLElement) {
    const prevTrigger = menuTriggers.get(this);
    const wasExiting = isPopoverExiting(this);
    const resumeState = wasExiting ? readLiveVisualState(this) : null;

    if (wasExiting && prevTrigger && prevTrigger !== trigger) {
      flushPopoverExit(this);
    } else if (wasExiting) {
      cancelPopoverMotion(this, { preserveStyles: true });
      exitingMenus.delete(this);
    } else {
      cancelPopoverMotion(this);
    }

    if (trigger) {
      menuTriggers.set(this, trigger);
    }

    if (!resumeState) {
      this.dataset.menuAnim = "prep";
    }

    try {
      await origShow.call(this, trigger);
    } finally {
      delete this.dataset.menuAnim;
    }

    if (!this.isConnected || !this.matches(":popover-open")) {
      clearPopoverVisual(this);
      return;
    }

    if (prefersReducedMotion()) {
      clearPopoverVisual(this);
      return;
    }

    const { isBelow, origin } = resolveMenuPlacement(this, trigger);
    const initial: PopoverVisualState = resumeState ?? {
      x: 0,
      y: isBelow ? -8 : 8,
      sx: 0.9,
      sy: 0.9,
      o: 0,
    };

    animatePopoverEnter(this, initial, origin);
  };

  proto.hide = function (this: MenuHost, restoreFocus = false) {
    if (prefersReducedMotion() || isSwapping) {
      exitingMenus.delete(this);
      cancelPopoverMotion(this);
      origHide.call(this, restoreFocus);
      return;
    }

    if (isPopoverExiting(this)) {
      return;
    }

    if (!this.isConnected || !this.matches(":popover-open")) {
      cancelPopoverMotion(this);
      origHide.call(this, restoreFocus);
      return;
    }

    const trigger = menuTriggers.get(this) ?? null;
    const { isBelow, origin } = resolveMenuPlacement(this, trigger);
    const startState = readLiveVisualState(this);

    if (trigger) {
      trigger.ariaExpanded = "false";
      if (restoreFocus && trigger.isConnected) {
        trigger.focus();
      }
    }

    exitingMenus.add(this);

    animatePopoverExit(
      this,
      { x: 0, y: isBelow ? -6 : 6, sx: 0.9, sy: 0.9 },
      () => {
        origHide.call(this, false);
      },
      {
        origin,
        startState,
        onCleanup: () => {
          exitingMenus.delete(this);
        },
      }
    );
  };

  proto.toggle = async function (this: MenuHost, trigger: HTMLElement) {
    if (isPopoverExiting(this)) {
      await this.show?.(trigger);
      return;
    }
    return origToggle.call(this, trigger);
  };
}

document.addEventListener("astro:before-swap", () => {
  isSwapping = true;
  flushAllExitingMenus();
});

document.addEventListener("astro:after-swap", () => {
  isSwapping = false;
});
