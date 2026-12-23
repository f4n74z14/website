import { prefersReducedMotion, readCssDurationMs } from "@/utils/client";
import { SPRING_PRESETS } from "@/utils/motion";
import { ensureTooltipsM3e } from "@/scripts/m3e";
import { createSpringDriver, type SpringDriver } from "@/scripts/motion";

type TooltipHost = HTMLElement & {
  isOpen?: boolean;
  disabled?: boolean;
  control?: HTMLElement | null;
  show?: () => Promise<void> | void;
  hide?: (restoreFocus?: boolean) => void;
  updateComplete?: Promise<boolean>;
};

type VisualState = {
  x: number;
  y: number;
  sx: number;
  sy: number;
  o: number;
};

type TooltipMotionHandle = {
  kind: "enter" | "flip" | "exit";
  getState: () => VisualState;
  cancel: (opts?: { preserveStyles?: boolean }) => void;
  flushExit?: () => void;
};

type ClosingSnapshot = {
  tooltip: TooltipHost;
  base: HTMLElement;
  rect: DOMRect;
  time: number;
};

type FlipSource = {
  rect: DOMRect;
  opacity: number;
  handoff: TooltipHost;
};

const RESTING_STATE: VisualState = { x: 0, y: 0, sx: 1, sy: 1, o: 1 };
const DEFAULT_EXIT_MS = 280;
const ENTER_OFFSET_PX = 8;
const EXIT_OFFSET_PX = 6;
const ENTER_SCALE = 0.88;
const EXIT_SCALE = 0.88;

let activeTooltip: TooltipHost | null = null;
let activeTrigger: HTMLElement | null = null;
let openScrollY = 0;
let motionPatched = false;
let isSwapping = false;
let lastClosingSnapshot: ClosingSnapshot | null = null;

const activeMotions = new WeakMap<TooltipHost, TooltipMotionHandle>();
const exitingTooltips = new Set<TooltipHost>();

function getTooltipBase(tooltip: TooltipHost): HTMLElement | null {
  return tooltip.shadowRoot?.querySelector<HTMLElement>(".base") ?? null;
}

function getTooltipControl(tooltip: TooltipHost): HTMLElement | null {
  if (tooltip.control?.isConnected) return tooltip.control;
  const forId = tooltip.getAttribute("for");
  if (!forId) return null;
  return document.getElementById(forId);
}

function getVerticalSign(tooltip: TooltipHost, base: HTMLElement): 1 | -1 {
  const control = getTooltipControl(tooltip);
  if (!control) return 1;
  const baseRect = base.getBoundingClientRect();
  const controlRect = control.getBoundingClientRect();
  if (baseRect.height <= 0 || controlRect.height <= 0) return 1;
  const baseCy = baseRect.top + baseRect.height / 2;
  const controlCy = controlRect.top + controlRect.height / 2;
  return baseCy <= controlCy ? 1 : -1;
}

function getExitDurationMs(): number {
  return readCssDurationMs(
    "--duration-tooltip",
    readCssDurationMs("--duration-effects-slow", DEFAULT_EXIT_MS)
  );
}

function applyVisual(base: HTMLElement, v: VisualState): void {
  const opacity = Math.max(0, Math.min(1, v.o));
  base.style.transform = `translate3d(${v.x.toFixed(2)}px, ${v.y.toFixed(2)}px, 0) scale(${v.sx.toFixed(4)}, ${v.sy.toFixed(4)})`;
  base.style.opacity = `${opacity.toFixed(3)}`;
}

function clearVisual(base: HTMLElement | null): void {
  if (!base) return;
  base.style.transform = "";
  base.style.transformOrigin = "";
  base.style.opacity = "";
  base.style.willChange = "";
  base.style.pointerEvents = "";
}

function cancelTooltipMotion(
  tooltip: TooltipHost,
  opts?: { preserveStyles?: boolean }
): void {
  const handle = activeMotions.get(tooltip);
  if (handle) {
    handle.cancel(opts);
    return;
  }
  exitingTooltips.delete(tooltip);
  delete tooltip.dataset.exiting;
  delete tooltip.dataset.flip;
  if (!opts?.preserveStyles) {
    clearVisual(getTooltipBase(tooltip));
  }
}

function flushAllExitingTooltips(): void {
  for (const tooltip of [...exitingTooltips]) {
    activeMotions.get(tooltip)?.flushExit?.();
  }
}

function runSpringMotion(
  tooltip: TooltipHost,
  base: HTMLElement,
  initial: VisualState,
  kind: "enter" | "flip",
  origin: string
): void {
  cancelTooltipMotion(tooltip);

  let current: VisualState = { ...initial };
  let stopped = false;

  if (kind === "flip") {
    tooltip.dataset.flip = "true";
  }
  base.style.willChange = "transform, opacity";
  base.style.transformOrigin = origin;
  base.style.pointerEvents = "";

  const cleanup = (opts?: { preserveStyles?: boolean }) => {
    if (stopped) return;
    stopped = true;
    driver.stop();
    if (activeMotions.get(tooltip) === handle) {
      activeMotions.delete(tooltip);
    }
    delete tooltip.dataset.flip;
    if (!opts?.preserveStyles) {
      clearVisual(base);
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
        applyVisual(base, current);
      },
      SPRING_PRESETS.spatialFast,
      () => {
        cleanup();
      }
    );

  const handle: TooltipMotionHandle = {
    kind,
    getState: () => ({ ...current }),
    cancel: cleanup,
  };

  activeMotions.set(tooltip, handle);
  applyVisual(base, current);
  driver.setTarget({ ...RESTING_STATE });
}

function runExitMotion(
  tooltip: TooltipHost,
  base: HTMLElement,
  startState: VisualState,
  sign: 1 | -1,
  onComplete: () => void
): void {
  cancelTooltipMotion(tooltip, { preserveStyles: true });

  const durationMs = getExitDurationMs();
  const targetY = sign * EXIT_OFFSET_PX;
  let current: VisualState = { ...startState };
  let rafId = 0;
  let stopped = false;
  const startTime = performance.now();

  exitingTooltips.add(tooltip);
  tooltip.dataset.exiting = "true";
  base.style.pointerEvents = "none";
  base.style.willChange = "transform, opacity";
  base.style.transformOrigin = sign > 0 ? "center bottom" : "center top";

  const initialRect = base.getBoundingClientRect();
  if (initialRect.width > 0 && initialRect.height > 0) {
    lastClosingSnapshot = {
      tooltip,
      base,
      rect: initialRect,
      time: startTime,
    };
  }

  const cleanup = (opts?: { preserveStyles?: boolean }) => {
    if (stopped) return;
    stopped = true;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    exitingTooltips.delete(tooltip);
    delete tooltip.dataset.exiting;
    if (activeMotions.get(tooltip) === handle) {
      activeMotions.delete(tooltip);
    }
    if (!opts?.preserveStyles) {
      clearVisual(base);
    }
  };

  const finish = () => {
    if (stopped) return;
    cleanup({ preserveStyles: true });
    if (lastClosingSnapshot?.tooltip === tooltip) {
      lastClosingSnapshot = null;
    }
    onComplete();
    clearVisual(base);
  };

  const tick = (now: number) => {
    if (stopped) return;
    const progress =
      durationMs > 0
        ? Math.min(1, Math.max(0, (now - startTime) / durationMs))
        : 1;
    const spatialEase = 1 - Math.pow(1 - progress, 2.2);
    const opacityFactor = Math.pow(1 - progress, 1.65);

    current = {
      x: startState.x * (1 - spatialEase),
      y: startState.y + (targetY - startState.y) * spatialEase,
      sx: startState.sx + (EXIT_SCALE - startState.sx) * spatialEase,
      sy: startState.sy + (EXIT_SCALE - startState.sy) * spatialEase,
      o: startState.o * opacityFactor,
    };

    applyVisual(base, current);

    if (lastClosingSnapshot?.tooltip === tooltip) {
      const liveRect = base.getBoundingClientRect();
      if (liveRect.width > 0 && liveRect.height > 0) {
        lastClosingSnapshot.rect = liveRect;
        lastClosingSnapshot.time = now;
      }
    }

    if (progress >= 1) {
      finish();
      return;
    }
    rafId = requestAnimationFrame(tick);
  };

  const handle: TooltipMotionHandle = {
    kind: "exit",
    getState: () => ({ ...current }),
    cancel: cleanup,
    flushExit: finish,
  };

  activeMotions.set(tooltip, handle);
  applyVisual(base, current);
  rafId = requestAnimationFrame(tick);
}

function findOpenTooltip(exclude?: TooltipHost): TooltipHost | null {
  for (const el of document.querySelectorAll<TooltipHost>(
    "m3e-rich-tooltip, m3e-tooltip"
  )) {
    if (el !== exclude && el.isOpen) return el;
  }
  return null;
}

function getLiveTooltipVisual(
  tooltip: TooltipHost,
  fallbackRect?: DOMRect
): { rect: DOMRect; opacity: number } | null {
  const base = getTooltipBase(tooltip);
  if (!base) return null;
  const cs = getComputedStyle(base);
  const opacity =
    cs.display === "none" ? 0 : Number.parseFloat(cs.opacity) || 0;
  if (opacity <= 0.08) return null;
  const liveRect = base.getBoundingClientRect();
  const rect =
    liveRect.width > 0 && liveRect.height > 0 ? liveRect : fallbackRect;
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;
  return { rect, opacity };
}

function captureFlipSource(incoming: TooltipHost): FlipSource | null {
  if (prefersReducedMotion()) return null;

  const openOther = findOpenTooltip(incoming);
  if (openOther) {
    const visual = getLiveTooltipVisual(openOther);
    if (!visual) return null;
    markTooltipHandoff(openOther);
    return { ...visual, handoff: openOther };
  }

  const prev = lastClosingSnapshot;
  const exitWindow = getExitDurationMs();
  if (
    prev &&
    prev.tooltip !== incoming &&
    prev.tooltip.isConnected &&
    performance.now() - prev.time < exitWindow
  ) {
    const visual = getLiveTooltipVisual(prev.tooltip, prev.rect);
    if (!visual) return null;
    markTooltipHandoff(prev.tooltip);
    return { ...visual, handoff: prev.tooltip };
  }

  return null;
}

function buildFlipInitialState(
  fromRect: DOMRect,
  toRect: DOMRect,
  fromOpacity: number
): VisualState {
  const fromCx = fromRect.left + fromRect.width / 2;
  const fromCy = fromRect.top + fromRect.height / 2;
  const toCx = toRect.left + toRect.width / 2;
  const toCy = toRect.top + toRect.height / 2;
  return {
    x: fromCx - toCx,
    y: fromCy - toCy,
    sx: Math.max(
      0.82,
      Math.min(1.18, fromRect.width / Math.max(1, toRect.width))
    ),
    sy: Math.max(
      0.84,
      Math.min(1.16, fromRect.height / Math.max(1, toRect.height))
    ),
    o: Math.max(0.2, fromOpacity),
  };
}

function markTooltipHandoff(tooltip: TooltipHost): void {
  tooltip.dataset.flipHandoff = "true";
  const motion = activeMotions.get(tooltip);
  if (motion?.flushExit) {
    motion.flushExit();
  } else {
    cancelTooltipMotion(tooltip);
  }
}

function installTooltipMotion(): void {
  if (motionPatched) return;
  const Ctor = customElements.get("m3e-rich-tooltip") as
    | (typeof HTMLElement & {
        prototype: {
          show: () => Promise<void> | void;
          hide: (restoreFocus?: boolean) => void;
        };
      })
    | undefined;
  if (!Ctor) return;
  motionPatched = true;

  const origShow = Ctor.prototype.show;
  const origHide = Ctor.prototype.hide;

  Ctor.prototype.hide = function (
    this: TooltipHost,
    restoreFocus?: boolean
  ): void {
    const base = getTooltipBase(this);
    const shouldSkipAnimation =
      this.dataset.flipHandoff === "true" ||
      isSwapping ||
      prefersReducedMotion() ||
      !this.isConnected ||
      !base ||
      !base.matches(":popover-open");

    if (shouldSkipAnimation) {
      cancelTooltipMotion(this);
      origHide.call(this, restoreFocus);
      clearVisual(base);
      return;
    }

    if (exitingTooltips.has(this)) return;

    const liveState = activeMotions.get(this)?.getState() ?? {
      ...RESTING_STATE,
    };
    const sign = getVerticalSign(this, base);
    runExitMotion(this, base, liveState, sign, () => {
      const shouldRestore =
        Boolean(restoreFocus) && this.contains(document.activeElement);
      origHide.call(this, shouldRestore);
    });
  };

  Ctor.prototype.show = async function (this: TooltipHost): Promise<void> {
    if (!this.isConnected || this.disabled) {
      await origShow.call(this);
      return;
    }

    let reversingState: VisualState | null = null;
    if (exitingTooltips.has(this)) {
      reversingState = activeMotions.get(this)?.getState() ?? null;
      cancelTooltipMotion(this, { preserveStyles: true });
      const existingBase = getTooltipBase(this);
      if (existingBase) existingBase.style.pointerEvents = "";
      // Clean up M3E's previous positionAnchor listener before reopening.
      origHide.call(this, false);
    }

    const source = reversingState ? null : captureFlipSource(this);
    lastClosingSnapshot = null;
    delete this.dataset.flipHandoff;

    if (!reversingState && !prefersReducedMotion()) {
      this.dataset.tooltipAnim = "prep";
    }

    await origShow.call(this);
    delete this.dataset.tooltipAnim;

    if (source) {
      requestAnimationFrame(() => {
        delete source.handoff.dataset.flipHandoff;
      });
    }

    const base = getTooltipBase(this);
    if (!this.isConnected || !this.isOpen || !base || prefersReducedMotion()) {
      clearVisual(base);
      return;
    }

    const toRect = base.getBoundingClientRect();
    if (toRect.width <= 0 || toRect.height <= 0) {
      clearVisual(base);
      return;
    }

    const sign = getVerticalSign(this, base);
    const anchorOrigin = sign > 0 ? "center bottom" : "center top";

    if (source) {
      const flipInitial = buildFlipInitialState(
        source.rect,
        toRect,
        source.opacity
      );
      runSpringMotion(this, base, flipInitial, "flip", "center center");
      return;
    }

    if (reversingState) {
      runSpringMotion(this, base, reversingState, "enter", anchorOrigin);
      return;
    }

    runSpringMotion(
      this,
      base,
      {
        x: 0,
        y: sign * ENTER_OFFSET_PX,
        sx: ENTER_SCALE,
        sy: ENTER_SCALE,
        o: 0,
      },
      "enter",
      anchorOrigin
    );
  };
}

function clearActiveTooltip(): void {
  activeTrigger?.removeAttribute("aria-expanded");
  activeTooltip = null;
  activeTrigger = null;
}

function closeActiveTooltip(): void {
  const tooltip = activeTooltip;
  clearActiveTooltip();
  tooltip?.hide?.();
}

function getTooltipFor(trigger: HTMLElement): TooltipHost | null {
  if (!trigger.id) return null;
  const escapedId = CSS.escape(trigger.id);
  return document.querySelector<TooltipHost>(
    `m3e-rich-tooltip[for="${escapedId}"], m3e-tooltip[for="${escapedId}"]`
  );
}

function openTooltip(tooltip: TooltipHost, trigger: HTMLElement): void {
  void tooltip.show?.();
  activeTooltip = tooltip;
  activeTrigger = trigger;
  activeTrigger.setAttribute("aria-expanded", "true");
  openScrollY = window.scrollY;
}

function warmAndMaybeOpenOnHover(trigger: HTMLElement): void {
  const tooltip = getTooltipFor(trigger);
  if (!tooltip || typeof tooltip.show === "function") {
    installTooltipMotion();
    return;
  }
  void ensureTooltipsM3e()
    .then(() => customElements.whenDefined(tooltip.tagName.toLowerCase()))
    .then(() => {
      installTooltipMotion();
      return tooltip.updateComplete;
    })
    .then(() => {
      if (
        tooltip.isConnected &&
        trigger.isConnected &&
        !tooltip.isOpen &&
        (trigger.matches(":hover") || trigger.matches(":focus-visible"))
      ) {
        void tooltip.show?.();
      }
    });
}

function initTooltips(): void {
  void customElements.whenDefined("m3e-rich-tooltip").then(() => {
    installTooltipMotion();
  });

  if (document.querySelector("m3e-rich-tooltip, m3e-tooltip")) {
    void ensureTooltipsM3e().then(() => {
      installTooltipMotion();
    });
  }

  document.addEventListener(
    "pointerover",
    e => {
      const target = e.target instanceof Element ? e.target : null;
      const trigger = target?.closest<HTMLElement>("abbr.custom-tooltip");
      if (trigger) warmAndMaybeOpenOnHover(trigger);
    },
    { passive: true }
  );

  document.addEventListener(
    "focusin",
    e => {
      const target = e.target instanceof Element ? e.target : null;
      const trigger = target?.closest<HTMLElement>("abbr.custom-tooltip");
      if (!trigger) return;
      const tooltip = getTooltipFor(trigger);
      if (
        tooltip &&
        exitingTooltips.has(tooltip) &&
        trigger.matches(":focus-visible")
      ) {
        void tooltip.show?.();
        return;
      }
      warmAndMaybeOpenOnHover(trigger);
    },
    { passive: true }
  );

  document.addEventListener(
    "click",
    (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      const trigger = target?.closest<HTMLElement>("abbr.custom-tooltip");

      if (!trigger) {
        if (activeTooltip) closeActiveTooltip();
        return;
      }

      const tooltip = getTooltipFor(trigger);
      if (!tooltip) return;

      // Stop before M3E's bubble click handler, which unconditionally hides non-interactive tooltips.
      e.stopPropagation();

      if (
        activeTooltip === tooltip &&
        tooltip.isOpen &&
        !exitingTooltips.has(tooltip)
      ) {
        closeActiveTooltip();
        return;
      }

      if (typeof tooltip.show !== "function") {
        void ensureTooltipsM3e()
          .then(() => customElements.whenDefined(tooltip.tagName.toLowerCase()))
          .then(() => {
            installTooltipMotion();
            return tooltip.updateComplete;
          })
          .then(() => {
            if (tooltip.isConnected && trigger.isConnected) {
              openTooltip(tooltip, trigger);
            }
          });
        return;
      }

      installTooltipMotion();
      openTooltip(tooltip, trigger);
    },
    { capture: true }
  );

  // Keep aria-expanded synced if M3E closes the active tooltip via hover/focus/other tooltip open.
  document.addEventListener(
    "toggle",
    (e: Event) => {
      const toggleEvent = e as ToggleEvent;
      if (
        toggleEvent.newState === "closed" &&
        e.target === activeTooltip &&
        !activeTooltip?.isOpen
      ) {
        clearActiveTooltip();
      }
    },
    { capture: true }
  );

  document.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key === "Escape" && activeTooltip) {
      closeActiveTooltip();
    }
  });

  window.addEventListener(
    "scroll",
    () => {
      if (activeTooltip && Math.abs(window.scrollY - openScrollY) > 12) {
        closeActiveTooltip();
      }
    },
    { passive: true }
  );

  document.addEventListener("astro:before-swap", () => {
    isSwapping = true;
    lastClosingSnapshot = null;
    closeActiveTooltip();
    flushAllExitingTooltips();
  });

  document.addEventListener("astro:after-swap", () => {
    isSwapping = false;
  });

  document.addEventListener("astro:page-load", () => {
    isSwapping = false;
    if (document.querySelector("m3e-rich-tooltip, m3e-tooltip")) {
      void ensureTooltipsM3e().then(() => {
        installTooltipMotion();
      });
    }
  });
}

initTooltips();
