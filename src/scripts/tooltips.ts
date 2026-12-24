import { prefersReducedMotion, readCssDurationMs } from "@/utils/client";
import { SPRING_PRESETS, formatGpuTransform } from "@/utils/motion";
import { ensureTooltipsM3e } from "@/scripts/m3e";
import {
  playGpuClose,
  playGpuSpring,
  readLiveVisualState,
  type GpuVisualState,
} from "@/scripts/motion";

type TooltipHost = HTMLElement & {
  isOpen?: boolean;
  disabled?: boolean;
  control?: HTMLElement | null;
  show?: () => Promise<void> | void;
  hide?: (restoreFocus?: boolean) => void;
  updateComplete?: Promise<boolean>;
};

type TooltipMotionHandle = {
  kind: "enter" | "flip" | "exit";
  getState: () => GpuVisualState;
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

const RESTING_STATE: GpuVisualState = { x: 0, y: 0, sx: 1, sy: 1, o: 1 };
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

function resolveVerticalSign(
  baseRect: DOMRect,
  controlRect: DOMRect | null
): 1 | -1 {
  if (!controlRect || baseRect.height <= 0 || controlRect.height <= 0) return 1;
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

function holdInlineState(base: HTMLElement, state: GpuVisualState): void {
  base.style.transform = formatGpuTransform(
    state.x,
    state.y,
    state.sx,
    state.sy
  );
  base.style.opacity = Math.max(0, Math.min(1, state.o)).toFixed(3);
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
  initial: GpuVisualState,
  kind: "enter" | "flip",
  origin: string
): void {
  cancelTooltipMotion(tooltip);

  let stopped = false;
  let anim: Animation | null = null;

  if (kind === "flip") {
    tooltip.dataset.flip = "true";
  }
  base.style.transform = "";
  base.style.opacity = "";
  base.style.willChange = "transform, opacity";
  base.style.transformOrigin = origin;
  base.style.pointerEvents = "";

  const cleanup = (opts?: { preserveStyles?: boolean }) => {
    if (stopped) return;
    stopped = true;
    const snapshot = opts?.preserveStyles ? readLiveVisualState(base) : null;
    anim?.cancel();
    anim = null;
    if (activeMotions.get(tooltip) === handle) {
      activeMotions.delete(tooltip);
    }
    delete tooltip.dataset.flip;
    if (snapshot) {
      holdInlineState(base, snapshot);
    } else if (!opts?.preserveStyles) {
      clearVisual(base);
    }
  };

  const handle: TooltipMotionHandle = {
    kind,
    getState: () => readLiveVisualState(base),
    cancel: cleanup,
  };

  activeMotions.set(tooltip, handle);
  anim = playGpuSpring(base, initial, RESTING_STATE, SPRING_PRESETS.spatialFast, {
    fill: "forwards",
    onFinished: () => {
      if (!stopped) cleanup();
    },
  });
}

function runExitMotion(
  tooltip: TooltipHost,
  base: HTMLElement,
  startState: GpuVisualState,
  sign: 1 | -1,
  initialRect: DOMRect,
  onComplete: () => void
): void {
  cancelTooltipMotion(tooltip, { preserveStyles: true });

  const durationMs = getExitDurationMs();
  const targetY = sign * EXIT_OFFSET_PX;
  let stopped = false;
  let anim: Animation | null = null;

  exitingTooltips.add(tooltip);
  tooltip.dataset.exiting = "true";
  base.style.pointerEvents = "none";
  base.style.willChange = "transform, opacity";
  base.style.transformOrigin = sign > 0 ? "center bottom" : "center top";

  if (initialRect.width > 0 && initialRect.height > 0) {
    lastClosingSnapshot = {
      tooltip,
      base,
      rect: initialRect,
      time: performance.now(),
    };
  }

  const cleanup = (opts?: { preserveStyles?: boolean }) => {
    if (stopped) return;
    stopped = true;
    const snapshot = opts?.preserveStyles ? readLiveVisualState(base) : null;
    anim?.cancel();
    anim = null;
    exitingTooltips.delete(tooltip);
    delete tooltip.dataset.exiting;
    if (activeMotions.get(tooltip) === handle) {
      activeMotions.delete(tooltip);
    }
    if (snapshot) {
      holdInlineState(base, snapshot);
    } else if (!opts?.preserveStyles) {
      clearVisual(base);
    }
  };

  const finish = () => {
    if (stopped) return;
    stopped = true;
    exitingTooltips.delete(tooltip);
    delete tooltip.dataset.exiting;
    if (activeMotions.get(tooltip) === handle) {
      activeMotions.delete(tooltip);
    }
    if (lastClosingSnapshot?.tooltip === tooltip) {
      lastClosingSnapshot = null;
    }
    // Hide the popover while fill:forwards still holds opacity 0 to avoid a 1-frame flash.
    onComplete();
    anim?.cancel();
    anim = null;
    clearVisual(base);
  };

  const handle: TooltipMotionHandle = {
    kind: "exit",
    getState: () => readLiveVisualState(base),
    cancel: cleanup,
    flushExit: finish,
  };

  activeMotions.set(tooltip, handle);
  base.style.transform = "";
  base.style.opacity = "";
  anim = playGpuClose(
    base,
    startState,
    { x: 0, y: targetY, sx: EXIT_SCALE, sy: EXIT_SCALE, o: 0 },
    durationMs,
    {
      onFinished: () => {
        if (!stopped) finish();
      },
    }
  );
}

function findOpenTooltip(exclude?: TooltipHost): TooltipHost | null {
  for (const el of document.querySelectorAll<TooltipHost>("m3e-rich-tooltip")) {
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
): GpuVisualState {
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

    // Batch all layout & computed-style reads strictly before writing exit styles.
    const liveState = activeMotions.has(this)
      ? readLiveVisualState(base)
      : { ...RESTING_STATE };
    const baseRect = base.getBoundingClientRect();
    const controlRect =
      getTooltipControl(this)?.getBoundingClientRect() ?? null;
    const sign = resolveVerticalSign(baseRect, controlRect);

    runExitMotion(this, base, liveState, sign, baseRect, () => {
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

    let reversingState: GpuVisualState | null = null;
    if (exitingTooltips.has(this)) {
      const existingBase = getTooltipBase(this);
      reversingState = existingBase ? readLiveVisualState(existingBase) : null;
      cancelTooltipMotion(this, { preserveStyles: true });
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

    const base = getTooltipBase(this);
    if (!this.isConnected || !this.isOpen || !base || prefersReducedMotion()) {
      delete this.dataset.tooltipAnim;
      clearVisual(base);
      return;
    }

    // Batch layout reads before clearing prep state and starting the WAAPI spring.
    const toRect = base.getBoundingClientRect();
    const controlRect =
      getTooltipControl(this)?.getBoundingClientRect() ?? null;
    delete this.dataset.tooltipAnim;

    if (source) {
      requestAnimationFrame(() => {
        delete source.handoff.dataset.flipHandoff;
      });
    }

    if (toRect.width <= 0 || toRect.height <= 0) {
      clearVisual(base);
      return;
    }

    const sign = resolveVerticalSign(toRect, controlRect);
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
    `m3e-rich-tooltip[for="${escapedId}"]`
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

  if (document.querySelector("m3e-rich-tooltip")) {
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
    if (document.querySelector("m3e-rich-tooltip")) {
      void ensureTooltipsM3e().then(() => {
        installTooltipMotion();
      });
    }
  });
}

initTooltips();
