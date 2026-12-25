import { prefersReducedMotion, readCssDurationMs } from "@/utils/client";
import { ensures, invariant, isNonEmptyRect } from "@/utils/contract";
import { SPRING_PRESETS, formatGpuTransform } from "@/utils/motion";
import { createTooltipGroupFsm } from "@/utils/overlayFsm";
import { ensureTooltipsM3e } from "@/scripts/m3e";
import {
  playGpuClose,
  playGpuSpring,
  readLiveVisualState,
  type GpuVisualState,
  type WaapiGroup,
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
  generation: number;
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

const tooltipGroup = createTooltipGroupFsm<TooltipHost>();
const activeMotions = new WeakMap<TooltipHost, TooltipMotionHandle>();
const exitingTooltips = new Set<TooltipHost>();
const bypassTooltipHide = new WeakSet<TooltipHost>();
const reversingTooltips = new WeakSet<TooltipHost>();

let activeTrigger: HTMLElement | null = null;
let openScrollY = 0;
let motionPatched = false;
let isSwapping = false;
let lastClosingSnapshot: ClosingSnapshot | null = null;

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

function setActiveTrigger(trigger: HTMLElement | null): void {
  if (activeTrigger && activeTrigger !== trigger) {
    activeTrigger.removeAttribute("aria-expanded");
  }
  activeTrigger = trigger;
  if (activeTrigger) {
    activeTrigger.setAttribute("aria-expanded", "true");
    openScrollY = window.scrollY;
  }
}

function assertClosedTooltipInvariant(
  tooltip: TooltipHost,
  base: HTMLElement | null
): void {
  if (tooltipGroup.getState(tooltip) !== "CLOSED") return;
  invariant(
    tooltip.dataset.exiting !== "true",
    "Closed tooltip must not retain data-exiting"
  );
  if (base) {
    invariant(
      !base.matches(":popover-open"),
      "Closed tooltip base must not remain :popover-open"
    );
  }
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

function callOrigHide(
  origHide: (restoreFocus?: boolean) => void,
  tooltip: TooltipHost,
  restoreFocus?: boolean
): void {
  bypassTooltipHide.add(tooltip);
  try {
    origHide.call(tooltip, restoreFocus);
  } finally {
    bypassTooltipHide.delete(tooltip);
  }
}

function runSpringMotion(
  tooltip: TooltipHost,
  base: HTMLElement,
  initial: GpuVisualState,
  kind: "enter" | "flip",
  origin: string,
  generation: number
): void {
  cancelTooltipMotion(tooltip, { preserveStyles: true });

  let stopped = false;
  let anim: WaapiGroup | null = null;

  if (kind === "flip") {
    tooltip.dataset.flip = "true";
  }
  holdInlineState(base, initial);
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
    generation,
    getState: () => readLiveVisualState(base),
    cancel: cleanup,
  };

  activeMotions.set(tooltip, handle);
  anim = playGpuSpring(
    base,
    initial,
    RESTING_STATE,
    SPRING_PRESETS.spatialFast,
    {
      fill: "forwards",
      onFinished: () => {
        if (stopped || !tooltipGroup.isCurrent(tooltip, generation)) return;
        cleanup();
        tooltipGroup.commitOpen(tooltip, generation);
      },
    }
  );
}

function runExitMotion(
  tooltip: TooltipHost,
  base: HTMLElement,
  startState: GpuVisualState,
  sign: 1 | -1,
  initialRect: DOMRect,
  generation: number,
  onComplete: () => void
): void {
  cancelTooltipMotion(tooltip, { preserveStyles: true });

  const baseDurationMs = getExitDurationMs();
  const durationMs = Math.max(
    110,
    Math.round(baseDurationMs * Math.max(0.35, startState.o))
  );
  const targetY = sign * EXIT_OFFSET_PX;
  let stopped = false;
  let anim: WaapiGroup | null = null;

  exitingTooltips.add(tooltip);
  tooltip.dataset.exiting = "true";
  base.style.pointerEvents = "none";
  base.style.willChange = "transform, opacity";
  base.style.transformOrigin = sign > 0 ? "center bottom" : "center top";

  if (isNonEmptyRect(initialRect)) {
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
    if (stopped || !tooltipGroup.isCurrent(tooltip, generation)) return;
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
    tooltipGroup.commitClose(tooltip, generation);
    assertClosedTooltipInvariant(tooltip, base);
  };

  const handle: TooltipMotionHandle = {
    kind: "exit",
    generation,
    getState: () => readLiveVisualState(base),
    cancel: cleanup,
    flushExit: finish,
  };

  activeMotions.set(tooltip, handle);
  holdInlineState(base, startState);
  anim = playGpuClose(
    base,
    startState,
    { x: 0, y: targetY, sx: EXIT_SCALE, sy: EXIT_SCALE, o: 0 },
    durationMs,
    {
      onFinished: () => {
        if (!stopped && tooltipGroup.isCurrent(tooltip, generation)) finish();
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
  const rect = isNonEmptyRect(liveRect) ? liveRect : fallbackRect;
  if (!rect || !isNonEmptyRect(rect)) return null;
  return { rect, opacity };
}

function flushHandoffTooltip(
  tooltip: TooltipHost,
  origHide?: (restoreFocus?: boolean) => void
): void {
  tooltip.dataset.flipHandoff = "true";
  const motion = activeMotions.get(tooltip);
  if (motion?.flushExit) {
    motion.flushExit();
  }
  cancelTooltipMotion(tooltip);
  exitingTooltips.delete(tooltip);
  delete tooltip.dataset.exiting;
  const base = getTooltipBase(tooltip);
  if (origHide && base?.matches(":popover-open")) {
    callOrigHide(origHide, tooltip, false);
  }
  clearVisual(base);
  tooltipGroup.forceClose(tooltip);
}

function captureFlipSource(
  incoming: TooltipHost,
  preferredHandoff: TooltipHost | null,
  origHide: (restoreFocus?: boolean) => void
): FlipSource | null {
  if (prefersReducedMotion()) {
    if (preferredHandoff) flushHandoffTooltip(preferredHandoff, origHide);
    return null;
  }

  const candidate = preferredHandoff ?? findOpenTooltip(incoming);
  if (candidate && candidate !== incoming) {
    const visual = getLiveTooltipVisual(candidate);
    flushHandoffTooltip(candidate, origHide);
    return visual ? { ...visual, handoff: candidate } : null;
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
    flushHandoffTooltip(prev.tooltip, origHide);
    return visual ? { ...visual, handoff: prev.tooltip } : null;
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
  const sx = Math.max(
    0.82,
    Math.min(1.18, fromRect.width / Math.max(1, toRect.width))
  );
  const sy = Math.max(
    0.84,
    Math.min(1.16, fromRect.height / Math.max(1, toRect.height))
  );
  ensures(
    sx >= 0.82 && sx <= 1.18 && sy >= 0.82 && sy <= 1.18,
    `Tooltip FLIP scale out of bounds: (${sx}, ${sy})`
  );
  return {
    x: fromCx - toCx,
    y: fromCy - toCy,
    sx,
    sy,
    o: Math.max(0.2, fromOpacity),
  };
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
    if (bypassTooltipHide.has(this)) {
      origHide.call(this, restoreFocus);
      return;
    }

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
      callOrigHide(origHide, this, restoreFocus);
      clearVisual(base);
      tooltipGroup.forceClose(this);
      if (tooltipGroup.getActive() === null) setActiveTrigger(null);
      assertClosedTooltipInvariant(this, base);
      return;
    }

    if (tooltipGroup.isClosing(this) || exitingTooltips.has(this)) return;

    // Batch all layout & computed-style reads strictly before writing exit styles.
    const liveState = activeMotions.has(this)
      ? readLiveVisualState(base)
      : { ...RESTING_STATE };
    const baseRect = base.getBoundingClientRect();
    const controlRect =
      getTooltipControl(this)?.getBoundingClientRect() ?? null;
    const sign = resolveVerticalSign(baseRect, controlRect);

    // Ensure FSM knows this tooltip is closing even if M3E opened it via hover.
    if (!tooltipGroup.isOpenLike(this)) {
      tooltipGroup.requestOpen(this);
    }
    const closeTx = tooltipGroup.requestClose(this);
    if (!closeTx.accepted) return;

    if (activeTrigger === getTooltipControl(this)) {
      setActiveTrigger(null);
    }

    runExitMotion(
      this,
      base,
      liveState,
      sign,
      baseRect,
      closeTx.generation,
      () => {
        const shouldRestore =
          Boolean(restoreFocus) && this.contains(document.activeElement);
        callOrigHide(origHide, this, shouldRestore);
      }
    );
  };

  const playTooltipEntrance = (
    tooltip: TooltipHost,
    source: FlipSource | null,
    reversingState: GpuVisualState | null,
    generation: number
  ): void => {
    const base = getTooltipBase(tooltip);
    if (!tooltip.isConnected || !tooltip.isOpen || !base) {
      delete tooltip.dataset.tooltipAnim;
      clearVisual(base);
      tooltipGroup.forceClose(tooltip);
      if (activeTrigger === getTooltipControl(tooltip)) setActiveTrigger(null);
      assertClosedTooltipInvariant(tooltip, base);
      return;
    }

    if (prefersReducedMotion()) {
      delete tooltip.dataset.tooltipAnim;
      clearVisual(base);
      tooltipGroup.commitOpen(tooltip, generation);
      return;
    }

    // Batch layout reads before clearing prep state and starting the WAAPI spring.
    const toRect = base.getBoundingClientRect();
    const controlRect =
      getTooltipControl(tooltip)?.getBoundingClientRect() ?? null;
    delete tooltip.dataset.tooltipAnim;

    if (source) {
      requestAnimationFrame(() => {
        delete source.handoff.dataset.flipHandoff;
      });
    }

    if (!isNonEmptyRect(toRect)) {
      clearVisual(base);
      tooltipGroup.commitOpen(tooltip, generation);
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
      runSpringMotion(
        tooltip,
        base,
        flipInitial,
        "flip",
        "center center",
        generation
      );
      return;
    }

    const initial: GpuVisualState = reversingState ?? {
      x: 0,
      y: sign * ENTER_OFFSET_PX,
      sx: ENTER_SCALE,
      sy: ENTER_SCALE,
      o: 0,
    };
    runSpringMotion(tooltip, base, initial, "enter", anchorOrigin, generation);
  };

  const reverseClosingTooltipInPlace = (
    tooltip: TooltipHost,
    base: HTMLElement
  ): void => {
    invariant(
      tooltip.isConnected && base.matches(":popover-open"),
      "In-place tooltip reversal requires a connected :popover-open base"
    );
    const reversingState = readLiveVisualState(base);
    const toRect = base.getBoundingClientRect();
    const controlRect =
      getTooltipControl(tooltip)?.getBoundingClientRect() ?? null;
    const sign = resolveVerticalSign(toRect, controlRect);
    const anchorOrigin = sign > 0 ? "center bottom" : "center top";

    cancelTooltipMotion(tooltip, { preserveStyles: true });
    holdInlineState(base, reversingState);
    base.style.pointerEvents = "";
    delete tooltip.dataset.tooltipAnim;
    delete tooltip.dataset.flipHandoff;
    lastClosingSnapshot = null;

    const { generation } = tooltipGroup.requestOpen(tooltip);
    setActiveTrigger(getTooltipControl(tooltip));
    runSpringMotion(
      tooltip,
      base,
      reversingState,
      "enter",
      anchorOrigin,
      generation
    );
    ensures(
      tooltip.dataset.tooltipAnim !== "prep" &&
        tooltip.dataset.exiting !== "true" &&
        base.matches(":popover-open"),
      "Reversed tooltip must remain :popover-open without prep or exiting flags"
    );
  };

  const cleanupSupersededShow = (tooltip: TooltipHost): void => {
    if (tooltipGroup.getActive() === tooltip) return;
    delete tooltip.dataset.tooltipAnim;
    reversingTooltips.delete(tooltip);
    const base = getTooltipBase(tooltip);
    if (tooltip.isOpen || base?.matches(":popover-open")) {
      callOrigHide(origHide, tooltip, false);
    }
    clearVisual(base);
  };

  Ctor.prototype.show = async function (this: TooltipHost): Promise<void> {
    if (!this.isConnected || this.disabled) {
      await origShow.call(this);
      return;
    }

    const existingBase = getTooltipBase(this);
    const currentState = tooltipGroup.getState(this);
    const isBasePopoverOpen = Boolean(
      this.isOpen && existingBase?.matches(":popover-open")
    );
    const wasClosing =
      tooltipGroup.isClosing(this) || exitingTooltips.has(this);
    const wasAlreadyActive =
      !wasClosing &&
      (currentState === "OPEN" || currentState === "OPENING") &&
      isBasePopoverOpen;

    if (wasAlreadyActive) {
      setActiveTrigger(getTooltipControl(this));
      return;
    }

    // Reverse in-place synchronously while the popover is still in the top layer
    // so cancelling close never runs hidePopover()/showPopover() or flashes opacity:0.
    if (wasClosing && existingBase && isBasePopoverOpen) {
      reverseClosingTooltipInPlace(this, existingBase);
      return;
    }

    let reversingState: GpuVisualState | null = null;
    if (wasClosing) {
      reversingTooltips.add(this);
      reversingState = existingBase ? readLiveVisualState(existingBase) : null;
      cancelTooltipMotion(this, { preserveStyles: true });
      if (existingBase) existingBase.style.pointerEvents = "";
      callOrigHide(origHide, this, false);
    }

    const { handoffFrom, reopenedFromClosing, generation } =
      tooltipGroup.requestOpen(this);
    const source =
      reversingState || reopenedFromClosing
        ? null
        : captureFlipSource(this, handoffFrom, origHide);
    lastClosingSnapshot = null;
    delete this.dataset.flipHandoff;
    setActiveTrigger(getTooltipControl(this));

    if (!reversingState && !prefersReducedMotion()) {
      this.dataset.tooltipAnim = "prep";
    }

    try {
      await origShow.call(this);
    } finally {
      if (tooltipGroup.isCurrent(this, generation)) {
        reversingTooltips.delete(this);
      }
    }

    if (!tooltipGroup.isCurrent(this, generation)) {
      cleanupSupersededShow(this);
      return;
    }

    playTooltipEntrance(this, source, reversingState, generation);
  };
}

function getTooltipFor(trigger: HTMLElement): TooltipHost | null {
  if (!trigger.id) return null;
  const escapedId = CSS.escape(trigger.id);
  return document.querySelector<TooltipHost>(
    `m3e-rich-tooltip[for="${escapedId}"]`
  );
}

function closeTooltip(tooltip: TooltipHost): void {
  if (activeTrigger === getTooltipControl(tooltip)) {
    setActiveTrigger(null);
  }
  tooltip.hide?.();
}

function closeActiveTooltip(): void {
  const active = tooltipGroup.getActive() ?? findOpenTooltip();
  setActiveTrigger(null);
  active?.hide?.();
}

function openTooltip(tooltip: TooltipHost, trigger: HTMLElement): void {
  setActiveTrigger(trigger);
  void tooltip.show?.();
}

function warmAndMaybeOpenOnHover(trigger: HTMLElement): void {
  const tooltip = getTooltipFor(trigger);
  if (!tooltip) return;

  if (typeof tooltip.show === "function") {
    installTooltipMotion();
    if (tooltipGroup.isClosing(tooltip) || exitingTooltips.has(tooltip)) {
      openTooltip(tooltip, trigger);
    }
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
        openTooltip(tooltip, trigger);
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
      if (trigger) {
        warmAndMaybeOpenOnHover(trigger);
        return;
      }
      const hoveredTooltip = target?.closest<TooltipHost>("m3e-rich-tooltip");
      if (
        hoveredTooltip &&
        (tooltipGroup.isClosing(hoveredTooltip) ||
          exitingTooltips.has(hoveredTooltip))
      ) {
        const control = getTooltipControl(hoveredTooltip);
        if (control) openTooltip(hoveredTooltip, control);
        else void hoveredTooltip.show?.();
      }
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
        (tooltipGroup.isClosing(tooltip) || exitingTooltips.has(tooltip)) &&
        trigger.matches(":focus-visible")
      ) {
        openTooltip(tooltip, trigger);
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
        if (tooltipGroup.getActive() || findOpenTooltip()) {
          closeActiveTooltip();
        }
        return;
      }

      const tooltip = getTooltipFor(trigger);
      if (!tooltip) return;

      // Stop before M3E's bubble click handler, which unconditionally hides non-interactive tooltips.
      e.stopPropagation();

      const isCurrentlyOpen =
        (tooltipGroup.isOpenLike(tooltip) || Boolean(tooltip.isOpen)) &&
        !tooltipGroup.isClosing(tooltip) &&
        !exitingTooltips.has(tooltip);

      if (isCurrentlyOpen) {
        closeTooltip(tooltip);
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

  // Keep FSM and aria-expanded synced if M3E closes a tooltip natively.
  document.addEventListener(
    "toggle",
    (e: Event) => {
      const toggleEvent = e as ToggleEvent;
      const target = e.target;
      if (
        toggleEvent.newState === "closed" &&
        target instanceof HTMLElement &&
        target.tagName === "M3E-RICH-TOOLTIP"
      ) {
        const tooltip = target as TooltipHost;
        if (
          !tooltip.isOpen &&
          !tooltipGroup.isClosing(tooltip) &&
          !reversingTooltips.has(tooltip) &&
          tooltipGroup.getState(tooltip) !== "OPENING"
        ) {
          tooltipGroup.forceClose(tooltip);
          if (activeTrigger === getTooltipControl(tooltip)) {
            setActiveTrigger(null);
          }
        }
      }
    },
    { capture: true }
  );

  document.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key === "Escape" && (tooltipGroup.getActive() || findOpenTooltip())) {
      closeActiveTooltip();
    }
  });

  window.addEventListener(
    "scroll",
    () => {
      if (
        (tooltipGroup.getActive() || findOpenTooltip()) &&
        Math.abs(window.scrollY - openScrollY) > 12
      ) {
        closeActiveTooltip();
      }
    },
    { passive: true }
  );

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return;
    lastClosingSnapshot = null;
    const active = tooltipGroup.getActive() ?? findOpenTooltip();
    setActiveTrigger(null);
    if (active) {
      active.dataset.flipHandoff = "true";
      active.hide?.(false);
      delete active.dataset.flipHandoff;
    }
    flushAllExitingTooltips();
    tooltipGroup.forceCloseAll();
  });

  document.addEventListener("astro:before-swap", () => {
    isSwapping = true;
    lastClosingSnapshot = null;
    closeActiveTooltip();
    flushAllExitingTooltips();
    tooltipGroup.forceCloseAll();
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
