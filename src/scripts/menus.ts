import { prefersReducedMotion, readCssDurationMs } from "@/utils/client";
import { SPRING_PRESETS } from "@/utils/motion";
import { createSpringDriver, type SpringDriver } from "@/scripts/motion";

export type PopoverVisualState = {
  x: number;
  y: number;
  sx: number;
  sy: number;
  o: number;
};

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

function applyVisual(el: HTMLElement, v: PopoverVisualState): void {
  const opacity = Math.max(0, Math.min(1, v.o));
  el.style.transform = `translate3d(${v.x.toFixed(2)}px, ${v.y.toFixed(2)}px, 0) scale(${v.sx.toFixed(4)}, ${v.sy.toFixed(4)})`;
  el.style.opacity = `${opacity.toFixed(3)}`;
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

  let current: PopoverVisualState = { ...initial };
  let stopped = false;

  el.style.willChange = "transform, opacity";
  if (origin) el.style.transformOrigin = origin;
  el.style.pointerEvents = "";

  const cleanup = (opts?: { preserveStyles?: boolean }) => {
    if (stopped) return;
    stopped = true;
    driver.stop();
    if (activeMotions.get(el) === handle) {
      activeMotions.delete(el);
    }
    if (!opts?.preserveStyles) {
      clearPopoverVisual(el);
    }
  };

  const driver: SpringDriver<"x" | "y" | "sx" | "sy" | "o"> =
    createSpringDriver(
      initial,
      v => {
        current = {
          x: v.x,
          y: v.y,
          sx: v.sx,
          sy: v.sy,
          o: Math.max(0, Math.min(1, v.o)),
        };
        applyVisual(el, current);
      },
      SPRING_PRESETS.spatialFast,
      () => {
        cleanup();
      }
    );

  const handle: PopoverMotionHandle = {
    kind: "enter",
    getState: () => ({ ...current }),
    cancel: cleanup,
  };

  activeMotions.set(el, handle);
  applyVisual(el, current);
  driver.setTarget({ ...RESTING_STATE });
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
  const prevState = options?.startState ??
    getPopoverMotionState(el) ?? { ...RESTING_STATE };
  cancelPopoverMotion(el, { preserveStyles: true });

  const durationMs = options?.durationMs ?? getSheetExitDurationMs();
  const targetX = target.x ?? 0;
  let current: PopoverVisualState = { ...prevState };
  let rafId = 0;
  let stopped = false;
  const startTime = performance.now();

  el.dataset.exiting = "true";
  el.style.pointerEvents = "none";
  el.style.willChange = "transform, opacity";
  if (options?.origin) el.style.transformOrigin = options.origin;

  const cleanup = (opts?: { preserveStyles?: boolean }) => {
    if (stopped) return;
    stopped = true;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    delete el.dataset.exiting;
    options?.onCleanup?.();
    if (activeMotions.get(el) === handle) {
      activeMotions.delete(el);
    }
    if (!opts?.preserveStyles) {
      clearPopoverVisual(el);
    }
  };

  const finish = () => {
    if (stopped) return;
    cleanup({ preserveStyles: true });
    onComplete();
    clearPopoverVisual(el);
  };

  const tick = (now: number) => {
    if (stopped) return;
    const progress =
      durationMs > 0
        ? Math.min(1, Math.max(0, (now - startTime) / durationMs))
        : 1;
    // Matches --ease-emphasized-accel spatial tuck + crisp opacity fade.
    const spatialEase = 1 - Math.pow(1 - progress, 2.2);
    const opacityFactor = Math.pow(1 - progress, 1.65);

    current = {
      x: prevState.x + (targetX - prevState.x) * spatialEase,
      y: prevState.y + (target.y - prevState.y) * spatialEase,
      sx: prevState.sx + (target.sx - prevState.sx) * spatialEase,
      sy: prevState.sy + (target.sy - prevState.sy) * spatialEase,
      o: prevState.o * opacityFactor,
    };

    applyVisual(el, current);

    if (progress >= 1) {
      finish();
      return;
    }
    rafId = requestAnimationFrame(tick);
  };

  const handle: PopoverMotionHandle = {
    kind: "exit",
    getState: () => ({ ...current }),
    cancel: cleanup,
    flushExit: finish,
  };

  activeMotions.set(el, handle);

  if (prefersReducedMotion() || isSwapping) {
    finish();
    return;
  }

  rafId = requestAnimationFrame(tick);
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
    { prototype: MenuHost } | undefined;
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
    const resumeState = wasExiting ? getPopoverMotionState(this) : null;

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
    if (trigger) {
      trigger.ariaExpanded = "false";
      if (restoreFocus && trigger.isConnected) {
        trigger.focus();
      }
    }

    const { isBelow, origin } = resolveMenuPlacement(this, trigger);
    exitingMenus.add(this);

    animatePopoverExit(
      this,
      { x: 0, y: isBelow ? -6 : 6, sx: 0.9, sy: 0.9 },
      () => {
        origHide.call(this, false);
      },
      {
        origin,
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
