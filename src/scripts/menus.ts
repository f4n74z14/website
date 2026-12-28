import { prefersReducedMotion, readCssDurationMs } from "@/utils/client";
import { invariant } from "@/utils/contract";
import { SPRING_PRESETS, formatGpuTransform } from "@/utils/motion";
import {
  createOverlayFsm,
  type OverlayFsm,
  type OverlayState,
} from "@/utils/overlayFsm";
import {
  playGpuClose,
  playGpuSpring,
  readLiveVisualState,
  type GpuVisualState,
  type WaapiGroup,
} from "@/scripts/motion";

export type PopoverVisualState = GpuVisualState;

export type PopoverMotionHandle = {
  kind: "enter" | "exit";
  generation: number;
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

const overlayFsms = new WeakMap<HTMLElement, OverlayFsm>();
const activeMotions = new WeakMap<HTMLElement, PopoverMotionHandle>();
const exitingMenus = new Set<MenuHost>();
const menuTriggers = new WeakMap<MenuHost, HTMLElement>();
const bypassMenuHide = new WeakSet<MenuHost>();

let menuMotionPatched = false;
let isSwapping = false;

function getOrCreateOverlayFsm(el: HTMLElement): OverlayFsm {
  let fsm = overlayFsms.get(el);
  if (!fsm) {
    fsm = createOverlayFsm(el.id || el.tagName.toLowerCase());
    overlayFsms.set(el, fsm);
  }
  return fsm;
}

function assertClosedDomInvariant(el: HTMLElement): void {
  const fsm = overlayFsms.get(el);
  if (!fsm || fsm.getState() !== "CLOSED") return;
  invariant(
    el.dataset.exiting !== "true",
    `${fsm.name}: CLOSED overlay must not retain data-exiting`
  );
  if (el.hasAttribute("popover") || el.tagName === "M3E-MENU") {
    invariant(
      !el.matches(":popover-open"),
      `${fsm.name}: CLOSED popover/menu must not remain :popover-open`
    );
  }
}

export function getOverlayState(el: HTMLElement): OverlayState {
  return overlayFsms.get(el)?.getState() ?? "CLOSED";
}

export function isOverlayOpenLike(el: HTMLElement): boolean {
  return overlayFsms.get(el)?.isOpenLike() ?? false;
}

export function canShowPopover(el: HTMLElement | null): el is HTMLElement {
  return Boolean(el && typeof el.showPopover === "function");
}

export function canHidePopover(el: HTMLElement | null): el is HTMLElement {
  return Boolean(el && typeof el.hidePopover === "function");
}

export function showTopLayerPopover(el: HTMLElement): void {
  if (!el.matches(":popover-open")) {
    el.showPopover();
  }
}

export function hideTopLayerPopover(el: HTMLElement): void {
  if (el.matches(":popover-open")) {
    el.hidePopover();
  }
}

export function forceCloseOverlay(el: HTMLElement): void {
  const fsm = getOrCreateOverlayFsm(el);
  cancelPopoverMotion(el);
  fsm.transition("FORCE_CLOSE");
  assertClosedDomInvariant(el);
}

export function getSheetExitDurationMs(): number {
  return readCssDurationMs(
    "--duration-sheet-close",
    readCssDurationMs("--duration-spatial-exit", DEFAULT_EXIT_MS)
  );
}

export function holdInlineState(
  el: HTMLElement,
  state: PopoverVisualState
): void {
  el.style.transform = formatGpuTransform(state.x, state.y, state.sx, state.sy);
  el.style.opacity = Math.max(0, Math.min(1, state.o)).toFixed(3);
}

export function clearPopoverVisual(el: HTMLElement): void {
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
    overlayFsms.get(el)?.isClosing() === true ||
    activeMotions.get(el)?.kind === "exit" ||
    el.dataset.exiting === "true"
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
  origin: string,
  options?: { generation?: number }
): void {
  const fsm = getOrCreateOverlayFsm(el);
  const generation =
    options?.generation !== undefined
      ? options.generation
      : fsm.transition(fsm.isClosing() ? "REOPEN_FROM_CLOSING" : "OPEN_START")
          .generation;

  if (!fsm.isCurrent(generation)) return;
  cancelPopoverMotion(el);

  if (prefersReducedMotion()) {
    clearPopoverVisual(el);
    fsm.transition("OPEN_COMMIT", generation);
    return;
  }

  let stopped = false;
  let anim: WaapiGroup | null = null;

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
    generation,
    getState: () => readLiveVisualState(el),
    cancel: cleanup,
  };

  activeMotions.set(el, handle);
  anim = playGpuSpring(el, initial, RESTING_STATE, SPRING_PRESETS.spatialFast, {
    fill: "forwards",
    onFinished: () => {
      if (stopped || !fsm.isCurrent(generation)) return;
      cleanup();
      fsm.transition("OPEN_COMMIT", generation);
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
  const fsm = getOrCreateOverlayFsm(el);
  if (
    fsm.getState() === "CLOSED" &&
    !el.matches(":popover-open") &&
    el.dataset.open !== "true"
  ) {
    onComplete();
    clearPopoverVisual(el);
    assertClosedDomInvariant(el);
    return;
  }

  // Sample live composited state strictly before cancelling any active animation.
  const prevState =
    options?.startState ??
    (activeMotions.has(el) ? readLiveVisualState(el) : { ...RESTING_STATE });
  cancelPopoverMotion(el, { preserveStyles: true });

  if (fsm.getState() === "CLOSED") {
    fsm.transition("OPEN_START");
    fsm.transition("OPEN_COMMIT");
  }
  const closeTx = fsm.transition("CLOSE_START");
  const generation = closeTx.generation;
  const baseDurationMs = options?.durationMs ?? getSheetExitDurationMs();
  const durationMs = Math.max(
    110,
    Math.round(baseDurationMs * Math.max(0.35, prevState.o))
  );
  let stopped = false;
  let anim: WaapiGroup | null = null;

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
    if (stopped || !fsm.isCurrent(generation)) return;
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
    fsm.transition("CLOSE_COMMIT", generation);
    assertClosedDomInvariant(el);
  };

  const handle: PopoverMotionHandle = {
    kind: "exit",
    generation,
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
      if (!stopped && fsm.isCurrent(generation)) finish();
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
    const fsm = getOrCreateOverlayFsm(this);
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

    const openTx = fsm.transition(
      fsm.isClosing() && (!prevTrigger || prevTrigger === trigger)
        ? "REOPEN_FROM_CLOSING"
        : "OPEN_START"
    );
    const openGen = openTx.generation;

    if (trigger) {
      menuTriggers.set(this, trigger);
    }

    if (!resumeState) {
      this.dataset.menuAnim = "prep";
    }

    try {
      await origShow.call(this, trigger);
    } finally {
      if (fsm.isCurrent(openGen)) {
        delete this.dataset.menuAnim;
      }
    }

    if (!fsm.isCurrent(openGen)) {
      if (!fsm.isOpenLike() && this.matches(":popover-open")) {
        bypassMenuHide.add(this);
        try {
          origHide.call(this, false);
        } finally {
          bypassMenuHide.delete(this);
        }
        clearPopoverVisual(this);
      }
      return;
    }

    if (!this.isConnected || !this.matches(":popover-open")) {
      clearPopoverVisual(this);
      fsm.transition("FORCE_CLOSE");
      assertClosedDomInvariant(this);
      return;
    }

    if (prefersReducedMotion()) {
      clearPopoverVisual(this);
      fsm.transition("OPEN_COMMIT", openGen);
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

    animatePopoverEnter(this, initial, origin, { generation: openGen });
  };

  proto.hide = function (this: MenuHost, restoreFocus = false) {
    if (bypassMenuHide.has(this)) {
      origHide.call(this, restoreFocus);
      return;
    }

    const fsm = getOrCreateOverlayFsm(this);
    if (prefersReducedMotion() || isSwapping) {
      exitingMenus.delete(this);
      cancelPopoverMotion(this);
      origHide.call(this, restoreFocus);
      fsm.transition("FORCE_CLOSE");
      assertClosedDomInvariant(this);
      return;
    }

    if (isPopoverExiting(this)) {
      return;
    }

    if (!this.isConnected || !this.matches(":popover-open")) {
      cancelPopoverMotion(this);
      origHide.call(this, restoreFocus);
      fsm.transition("FORCE_CLOSE");
      assertClosedDomInvariant(this);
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
        bypassMenuHide.add(this);
        try {
          origHide.call(this, false);
        } finally {
          bypassMenuHide.delete(this);
        }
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

document.addEventListener(
  "toggle",
  event => {
    const toggleEvent = event as ToggleEvent;
    const target = event.target;
    if (
      toggleEvent.newState === "closed" &&
      target instanceof HTMLElement &&
      target.tagName === "M3E-MENU"
    ) {
      const menu = target as MenuHost;
      if (
        !menu.matches(":popover-open") &&
        !isPopoverExiting(menu) &&
        getOverlayState(menu) !== "OPENING"
      ) {
        exitingMenus.delete(menu);
        forceCloseOverlay(menu);
        const trigger = menuTriggers.get(menu);
        if (trigger) trigger.ariaExpanded = "false";
      }
    }
  },
  { capture: true }
);

document.addEventListener("visibilitychange", () => {
  if (document.hidden) flushAllExitingMenus();
});

document.addEventListener("astro:before-swap", () => {
  isSwapping = true;
  flushAllExitingMenus();
});

document.addEventListener("astro:after-swap", () => {
  isSwapping = false;
});
