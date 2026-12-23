import { prefersReducedMotion } from "@/utils/client";
import { SPRING_PRESETS } from "@/utils/motion";
import { ensureTooltipsM3e } from "@/scripts/m3e";
import { createSpringDriver, type SpringDriver } from "@/scripts/motion";

type TooltipHost = HTMLElement & {
  isOpen?: boolean;
  disabled?: boolean;
  show?: () => Promise<void> | void;
  hide?: (restoreFocus?: boolean) => void;
  updateComplete?: Promise<boolean>;
};

type FlipControl = {
  driver: SpringDriver<"x" | "y" | "sx" | "sy" | "o">;
  base: HTMLElement;
  cleanup: (opts?: { preserveTransform?: boolean }) => void;
};

type ClosingSnapshot = {
  tooltip: TooltipHost;
  base: HTMLElement;
  rect: DOMRect;
  time: number;
};

const EXIT_WINDOW_MS = 300;

let activeTooltip: TooltipHost | null = null;
let activeTrigger: HTMLElement | null = null;
let openScrollY = 0;
let flipPatched = false;
let lastClosingSnapshot: ClosingSnapshot | null = null;

const activeFlips = new WeakMap<TooltipHost, FlipControl>();
const pendingTransformClear = new WeakMap<
  HTMLElement,
  ReturnType<typeof setTimeout>
>();

function getTooltipBase(tooltip: TooltipHost): HTMLElement | null {
  return tooltip.shadowRoot?.querySelector<HTMLElement>(".base") ?? null;
}

function clearPendingTransformTimer(base: HTMLElement): void {
  const timer = pendingTransformClear.get(base);
  if (timer !== undefined) {
    clearTimeout(timer);
    pendingTransformClear.delete(base);
  }
}

function stopTooltipFlip(
  tooltip: TooltipHost,
  opts?: { preserveTransform?: boolean }
): void {
  const active = activeFlips.get(tooltip);
  if (active) {
    active.cleanup(opts);
    return;
  }
  const base = getTooltipBase(tooltip);
  if (base && !opts?.preserveTransform) {
    clearPendingTransformTimer(base);
    base.style.transform = "";
    base.style.transformOrigin = "";
    base.style.opacity = "";
    base.style.willChange = "";
  }
  delete tooltip.dataset.flip;
}

function playTooltipFlip(
  tooltip: TooltipHost,
  base: HTMLElement,
  fromRect: DOMRect,
  toRect: DOMRect,
  fromOpacity: number
): void {
  stopTooltipFlip(tooltip);
  clearPendingTransformTimer(base);

  if (
    prefersReducedMotion() ||
    fromRect.width <= 0 ||
    fromRect.height <= 0 ||
    toRect.width <= 0 ||
    toRect.height <= 0
  ) {
    delete tooltip.dataset.flip;
    return;
  }

  const fromCx = fromRect.left + fromRect.width / 2;
  const fromCy = fromRect.top + fromRect.height / 2;
  const toCx = toRect.left + toRect.width / 2;
  const toCy = toRect.top + toRect.height / 2;
  const dx = fromCx - toCx;
  const dy = fromCy - toCy;
  const sx = Math.max(
    0.84,
    Math.min(1.16, fromRect.width / Math.max(1, toRect.width))
  );
  const sy = Math.max(
    0.86,
    Math.min(1.14, fromRect.height / Math.max(1, toRect.height))
  );

  tooltip.dataset.flip = "true";
  base.style.willChange = "transform, opacity";
  base.style.transformOrigin = "center center";

  const applyFrame = (v: {
    x: number;
    y: number;
    sx: number;
    sy: number;
    o: number;
  }) => {
    base.style.transform = `translate3d(${v.x.toFixed(2)}px, ${v.y.toFixed(2)}px, 0) scale(${v.sx.toFixed(4)}, ${v.sy.toFixed(4)})`;
    if (fromOpacity < 0.99) {
      base.style.opacity = `${Math.max(0, Math.min(1, v.o)).toFixed(3)}`;
    }
  };

  let cleaned = false;
  const cleanup = (opts?: { preserveTransform?: boolean }) => {
    if (cleaned) return;
    cleaned = true;
    driver.stop();
    activeFlips.delete(tooltip);
    delete tooltip.dataset.flip;
    base.style.opacity = "";
    base.style.willChange = "";
    if (!opts?.preserveTransform) {
      base.style.transform = "";
      base.style.transformOrigin = "";
    }
  };

  const driver = createSpringDriver(
    { x: dx, y: dy, sx, sy, o: fromOpacity },
    applyFrame,
    SPRING_PRESETS.spatialFast,
    () => {
      cleanup();
    }
  );

  activeFlips.set(tooltip, { driver, base, cleanup });
  applyFrame({ x: dx, y: dy, sx, sy, o: fromOpacity });
  driver.setTarget({ x: 0, y: 0, sx: 1, sy: 1, o: 1 });
}

function findOpenTooltip(exclude?: TooltipHost): TooltipHost | null {
  for (const el of document.querySelectorAll<TooltipHost>(
    "m3e-rich-tooltip, m3e-tooltip"
  )) {
    if (el !== exclude && el.isOpen) return el;
  }
  return null;
}

type FlipSource = {
  rect: DOMRect;
  opacity: number;
  handoff: TooltipHost;
};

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
  if (
    prev &&
    prev.tooltip !== incoming &&
    prev.tooltip.isConnected &&
    performance.now() - prev.time < EXIT_WINDOW_MS
  ) {
    const visual = getLiveTooltipVisual(prev.tooltip, prev.rect);
    if (!visual) return null;
    markTooltipHandoff(prev.tooltip);
    return { ...visual, handoff: prev.tooltip };
  }

  return null;
}

function installTooltipFlipSupport(): void {
  if (flipPatched) return;
  const Ctor = customElements.get("m3e-rich-tooltip") as
    | (typeof HTMLElement & {
        prototype: {
          show: () => Promise<void> | void;
          hide: (restoreFocus?: boolean) => void;
        };
      })
    | undefined;
  if (!Ctor) return;
  flipPatched = true;

  const origShow = Ctor.prototype.show;
  const origHide = Ctor.prototype.hide;

  Ctor.prototype.hide = function (
    this: TooltipHost,
    restoreFocus?: boolean
  ): void {
    const base = getTooltipBase(this);
    if (base && this.isOpen && this.dataset.flipHandoff !== "true") {
      const rect = base.getBoundingClientRect();
      const cs = getComputedStyle(base);
      const isFlipped = activeFlips.has(this);
      stopTooltipFlip(this, { preserveTransform: isFlipped });
      if (isFlipped && base.style.transform) {
        clearPendingTransformTimer(base);
        const timer = setTimeout(() => {
          pendingTransformClear.delete(base);
          if (!this.isOpen) {
            base.style.transform = "";
            base.style.transformOrigin = "";
          }
        }, EXIT_WINDOW_MS + 40);
        pendingTransformClear.set(base, timer);
      }
      if (cs.display !== "none" && rect.width > 0 && rect.height > 0) {
        lastClosingSnapshot = {
          tooltip: this,
          base,
          rect,
          time: performance.now(),
        };
      }
    } else if (this.dataset.flipHandoff === "true") {
      stopTooltipFlip(this);
    }
    origHide.call(this, restoreFocus);
  };

  Ctor.prototype.show = async function (this: TooltipHost): Promise<void> {
    if (!this.isConnected || this.disabled) {
      await origShow.call(this);
      return;
    }

    const source = captureFlipSource(this);
    lastClosingSnapshot = null;
    delete this.dataset.flipHandoff;
    if (source) {
      stopTooltipFlip(this);
      this.dataset.flip = "true";
    }

    await origShow.call(this);

    if (source) {
      requestAnimationFrame(() => {
        delete source.handoff.dataset.flipHandoff;
      });
    }

    if (!source) return;

    const base = getTooltipBase(this);
    if (!this.isConnected || !this.isOpen || !base) {
      delete this.dataset.flip;
      return;
    }

    const toRect = base.getBoundingClientRect();
    playTooltipFlip(this, base, source.rect, toRect, source.opacity);
  };
}

function markTooltipHandoff(tooltip: TooltipHost): void {
  stopTooltipFlip(tooltip);
  tooltip.dataset.flipHandoff = "true";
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
    installTooltipFlipSupport();
    return;
  }
  void ensureTooltipsM3e()
    .then(() => customElements.whenDefined(tooltip.tagName.toLowerCase()))
    .then(() => {
      installTooltipFlipSupport();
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
    installTooltipFlipSupport();
  });

  if (document.querySelector("m3e-rich-tooltip, m3e-tooltip")) {
    void ensureTooltipsM3e().then(() => {
      installTooltipFlipSupport();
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
      if (trigger) warmAndMaybeOpenOnHover(trigger);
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

      if (activeTooltip === tooltip && tooltip.isOpen) {
        closeActiveTooltip();
        return;
      }

      if (typeof tooltip.show !== "function") {
        void ensureTooltipsM3e()
          .then(() => customElements.whenDefined(tooltip.tagName.toLowerCase()))
          .then(() => {
            installTooltipFlipSupport();
            return tooltip.updateComplete;
          })
          .then(() => {
            if (tooltip.isConnected && trigger.isConnected) {
              openTooltip(tooltip, trigger);
            }
          });
        return;
      }

      installTooltipFlipSupport();
      openTooltip(tooltip, trigger);
    },
    { capture: true }
  );

  // Keep aria-expanded synced if M3E closes the active tooltip via hover/focus/other tooltip open.
  document.addEventListener(
    "toggle",
    (e: Event) => {
      const toggleEvent = e as ToggleEvent;
      if (toggleEvent.newState === "closed" && e.target === activeTooltip) {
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
    lastClosingSnapshot = null;
    closeActiveTooltip();
  });

  document.addEventListener("astro:page-load", () => {
    if (document.querySelector("m3e-rich-tooltip, m3e-tooltip")) {
      void ensureTooltipsM3e().then(() => {
        installTooltipFlipSupport();
      });
    }
  });
}

initTooltips();
