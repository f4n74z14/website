import {
  prefersReducedMotion,
  readCssDurationMs,
  triggerHapticTick,
} from "@/utils/client";
import {
  SPRING_PRESETS,
  bakeCloseTrajectory,
  bakeSpringTrajectory,
  computeFlipDelta,
  computeMagneticPull,
  formatGpuTransform,
  parseMatrixTransform,
  parseScaleValue,
  rubberBand,
  shouldDismissGesture,
  type BakedTrajectory,
  type GpuVisualState,
  type RectLike,
  type SpringConfig,
  type SpringState,
} from "@/utils/motion";
import {
  computeScrollProgress,
  createBottomArrivalDetector,
  createScrollVelocityTracker,
  type ScrollProgressResult,
} from "@/utils/scrollProgress";

export type { GpuVisualState };

function readCurrentScrollTop(): number {
  const scroller = document.scrollingElement ?? document.documentElement;
  return Math.max(scroller.scrollTop, window.scrollY || 0);
}

export function readScrollProgress(): ScrollProgressResult {
  const root = document.documentElement;
  const scroller = document.scrollingElement ?? root;
  const vv = window.visualViewport;
  return computeScrollProgress({
    scrollTop: readCurrentScrollTop(),
    scrollHeight: scroller.scrollHeight,
    clientHeight: scroller.clientHeight || root.clientHeight,
    innerHeight: window.innerHeight,
    visualViewportHeight: vv?.height ?? null,
    visualViewportScale: vv?.scale ?? null,
  });
}

export function subscribeScrollMetrics(listener: () => void): () => void {
  const vv = window.visualViewport;
  window.addEventListener("scroll", listener, { passive: true });
  window.addEventListener("scrollend", listener, { passive: true });
  window.addEventListener("resize", listener, { passive: true });
  vv?.addEventListener("resize", listener, { passive: true });
  vv?.addEventListener("scroll", listener, { passive: true });
  return () => {
    window.removeEventListener("scroll", listener);
    window.removeEventListener("scrollend", listener);
    window.removeEventListener("resize", listener);
    vv?.removeEventListener("resize", listener);
    vv?.removeEventListener("scroll", listener);
  };
}

export function readLiveVisualState(el: HTMLElement): GpuVisualState {
  const cs = getComputedStyle(el);
  const matrix = parseMatrixTransform(cs.transform);
  const parsedOpacity = Number.parseFloat(cs.opacity);
  const opacity = Number.isFinite(parsedOpacity)
    ? Math.max(0, Math.min(1, parsedOpacity))
    : 1;
  return {
    x: matrix.x,
    y: matrix.y,
    sx: matrix.sx,
    sy: matrix.sy,
    o: opacity,
  };
}

export function buildTransformKeyframes(
  trajectory: BakedTrajectory<keyof GpuVisualState>,
  includeOpacity = true
): Keyframe[] {
  return trajectory.samples.map((s, idx) => {
    const frame: Keyframe = {
      transform: formatGpuTransform(s.x, s.y, s.sx, s.sy),
      offset: trajectory.offsets[idx],
    };
    if (includeOpacity) {
      frame.opacity = Math.max(0, Math.min(1, s.o)).toFixed(3);
    }
    return frame;
  });
}

function runWaapi(
  el: HTMLElement,
  keyframes: Keyframe[],
  durationMs: number,
  options?: {
    fill?: FillMode;
    easing?: string;
    onFinished?: () => void;
    onCancel?: () => void;
  }
): Animation | null {
  if (durationMs <= 0 || keyframes.length < 2 || typeof el.animate !== "function") {
    options?.onFinished?.();
    return null;
  }
  const anim = el.animate(keyframes, {
    duration: durationMs,
    easing: options?.easing ?? "linear",
    fill: options?.fill ?? "forwards",
  });
  if (options?.onFinished) {
    anim.finished.then(options.onFinished, () => {
      options?.onCancel?.();
    });
  }
  return anim;
}

export function playGpuSpring(
  el: HTMLElement,
  initial: Record<keyof GpuVisualState, SpringState | number>,
  target: GpuVisualState,
  config: SpringConfig = SPRING_PRESETS.spatialFast,
  options?: {
    includeOpacity?: boolean;
    fill?: FillMode;
    onFinished?: () => void;
  }
): Animation | null {
  const trajectory = bakeSpringTrajectory(initial, target, config);
  const keyframes = buildTransformKeyframes(
    trajectory,
    options?.includeOpacity ?? true
  );
  return runWaapi(el, keyframes, trajectory.durationMs, {
    fill: options?.fill ?? "forwards",
    onFinished: options?.onFinished,
  });
}

export function playGpuClose(
  el: HTMLElement,
  start: GpuVisualState,
  target: { x?: number; y: number; sx: number; sy: number; o?: number },
  durationMs: number,
  options?: { onFinished?: () => void }
): Animation | null {
  const trajectory = bakeCloseTrajectory(start, target, durationMs);
  const keyframes = buildTransformKeyframes(trajectory, true);
  return runWaapi(el, keyframes, trajectory.durationMs, {
    fill: "forwards",
    onFinished: options?.onFinished,
  });
}

export function playFlipEntrance(
  el: HTMLElement,
  fromRect: RectLike,
  config: SpringConfig = SPRING_PRESETS.spatialDefault
): () => void {
  if (prefersReducedMotion()) return () => {};
  const lastRect = el.getBoundingClientRect();
  if (lastRect.width === 0 || lastRect.height === 0) return () => {};

  const delta = computeFlipDelta(fromRect, lastRect);
  // Keep dock expansion subtle and grounded instead of flying across the whole page.
  const startX = Math.max(-160, Math.min(160, delta.dx * 0.25));
  const startY = Math.max(-28, Math.min(44, delta.dy * 0.12 + 24));
  const startSx = Math.max(0.86, Math.min(1, delta.sx * 0.5 + 0.5));
  const startSy = Math.max(0.86, Math.min(1, delta.sy * 0.5 + 0.5));

  el.style.willChange = "transform";
  let cancelled = false;
  let anim: Animation | null = null;

  const stop = () => {
    if (cancelled) return;
    cancelled = true;
    anim?.cancel();
    anim = null;
    el.style.willChange = "";
  };

  anim = playGpuSpring(
    el,
    { x: startX, y: startY, sx: startSx, sy: startSy, o: 1 },
    { x: 0, y: 0, sx: 1, sy: 1, o: 1 },
    config,
    {
      includeOpacity: false,
      onFinished: () => {
        if (!cancelled) stop();
      },
    }
  );

  return stop;
}

export function bindSwipeToDismiss(
  surface: HTMLElement,
  options: {
    onDismiss: () => void;
    ignoreSelector?: string;
    canStart?: (target: Element) => boolean;
    distanceThreshold?: number;
    velocityThreshold?: number;
    preserveTransformOnDismiss?: boolean;
  }
): () => void {
  const {
    onDismiss,
    ignoreSelector = "m3e-slider, m3e-seekbar, m3e-icon-button, m3e-button, a, button",
    canStart,
    distanceThreshold = 48,
    velocityThreshold = 420,
    preserveTransformOnDismiss = false,
  } = options;

  let pointerId: number | null = null;
  let startY = 0;
  let startX = 0;
  let baseOffsetY = 0;
  let lastY = 0;
  let lastTime = 0;
  let velocity = 0;
  let dragging = false;
  let currentOffset = 0;
  let pendingVisualY = 0;
  let dragRaf = 0;
  let snapAnim: Animation | null = null;
  let snapToken = 0;

  const cancelSnap = () => {
    snapToken += 1;
    snapAnim?.cancel();
    snapAnim = null;
  };

  const cancelDragRaf = () => {
    if (dragRaf) {
      cancelAnimationFrame(dragRaf);
      dragRaf = 0;
    }
  };

  const flushDragFrame = () => {
    dragRaf = 0;
    currentOffset = pendingVisualY;
    surface.style.transform = `translate3d(0, ${pendingVisualY.toFixed(2)}px, 0)`;
  };

  const resetPointer = () => {
    pointerId = null;
    dragging = false;
    baseOffsetY = 0;
  };

  const runSnapBack = (fromY: number, fromVelocity: number) => {
    cancelSnap();
    const token = snapToken;
    const trajectory = bakeSpringTrajectory(
      { y: { position: fromY, velocity: fromVelocity } },
      { y: 0 },
      SPRING_PRESETS.sheet
    );
    const keyframes: Keyframe[] = trajectory.samples.map((s, idx) => ({
      transform: `translate3d(0, ${s.y.toFixed(2)}px, 0)`,
      offset: trajectory.offsets[idx],
    }));
    surface.style.transform = "";
    surface.style.willChange = "transform";
    snapAnim = runWaapi(surface, keyframes, trajectory.durationMs, {
      fill: "forwards",
      onFinished: () => {
        if (snapToken !== token) return;
        snapAnim = null;
        currentOffset = 0;
        surface.style.transform = "";
        surface.style.willChange = "";
      },
    });
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || prefersReducedMotion()) return;
    if (
      e.target instanceof Element &&
      (e.target.closest(ignoreSelector) || (canStart && !canStart(e.target)))
    ) {
      return;
    }
    const liveY = snapAnim
      ? parseMatrixTransform(getComputedStyle(surface).transform).y
      : currentOffset;
    if (snapAnim) {
      cancelSnap();
      surface.style.transform = `translate3d(0, ${liveY.toFixed(2)}px, 0)`;
    }
    baseOffsetY = liveY;
    currentOffset = liveY;
    pointerId = e.pointerId;
    startY = e.clientY;
    startX = e.clientX;
    lastY = e.clientY;
    lastTime = performance.now();
    velocity = 0;
    dragging = false;
  };

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    const rawDy = e.clientY - startY + baseOffsetY;
    const rawDx = e.clientX - startX;

    if (!dragging) {
      if (Math.abs(e.clientY - startY) < 8 || Math.abs(rawDx) > Math.abs(e.clientY - startY)) {
        return;
      }
      dragging = true;
      surface.style.willChange = "transform";
      try {
        surface.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failures from synthetic pointer events.
      }
    }

    const now = performance.now();
    const dt = Math.max(1, now - lastTime) / 1000;
    velocity = (e.clientY - lastY) / dt;
    lastY = e.clientY;
    lastTime = now;

    pendingVisualY =
      rawDy < 0
        ? rubberBand(rawDy, Math.max(80, surface.offsetHeight), 0.32)
        : rawDy;
    currentOffset = pendingVisualY;
    if (!dragRaf) {
      dragRaf = requestAnimationFrame(flushDragFrame);
    }
  };

  const finishDrag = (e: PointerEvent, cancelled: boolean) => {
    if (e.pointerId !== pointerId) return;
    const wasDragging = dragging;
    const finalOffset = pendingVisualY || currentOffset;
    const finalVelocity = velocity;
    cancelDragRaf();
    resetPointer();
    if (!wasDragging) return;

    try {
      surface.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if already released.
    }

    if (
      !cancelled &&
      shouldDismissGesture(
        finalOffset,
        finalVelocity,
        distanceThreshold,
        velocityThreshold
      )
    ) {
      if (!preserveTransformOnDismiss) {
        surface.style.transform = "";
        surface.style.willChange = "";
      } else {
        surface.style.transform = `translate3d(0, ${finalOffset.toFixed(2)}px, 0)`;
      }
      currentOffset = 0;
      pendingVisualY = 0;
      triggerHapticTick(8);
      onDismiss();
      return;
    }

    pendingVisualY = 0;
    runSnapBack(finalOffset, finalVelocity);
  };

  const onPointerUp = (e: PointerEvent) => finishDrag(e, false);
  const onPointerCancel = (e: PointerEvent) => finishDrag(e, true);

  surface.addEventListener("pointerdown", onPointerDown);
  surface.addEventListener("pointermove", onPointerMove);
  surface.addEventListener("pointerup", onPointerUp);
  surface.addEventListener("pointercancel", onPointerCancel);

  return () => {
    cancelDragRaf();
    cancelSnap();
    surface.removeEventListener("pointerdown", onPointerDown);
    surface.removeEventListener("pointermove", onPointerMove);
    surface.removeEventListener("pointerup", onPointerUp);
    surface.removeEventListener("pointercancel", onPointerCancel);
    surface.style.transform = "";
    surface.style.willChange = "";
  };
}

// ---- Desktop Header FLIP Active Nav Indicator (GPU WAAPI) ----
const desktopNavMedia = window.matchMedia("(min-width: 768px)");
let prevNavRect: { x: number; y: number; w: number; h: number } | null = null;
let navAnim: Animation | null = null;
let navToken = 0;

function stopNavAnim(): void {
  navToken += 1;
  navAnim?.cancel();
  navAnim = null;
}

function measureNavItem(
  menu: HTMLElement,
  item: HTMLElement
): { x: number; y: number; w: number; h: number } {
  const mr = menu.getBoundingClientRect();
  const ir = item.getBoundingClientRect();
  return {
    x: ir.left - mr.left,
    y: ir.top - mr.top,
    w: ir.width,
    h: ir.height,
  };
}

function getActiveDesktopNavItem(menu: HTMLElement): HTMLElement | null {
  const candidates = menu.querySelectorAll<HTMLElement>(
    'm3e-button.nav-pill-btn[aria-current="page"]'
  );
  for (const el of candidates) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return el;
  }
  return null;
}

function syncHeaderFlipNav(): void {
  const menu = document.getElementById("menu-items");
  if (!menu) return;

  if (!desktopNavMedia.matches) {
    stopNavAnim();
    delete menu.dataset.flipActive;
    menu.querySelector(".nav-flip-indicator")?.remove();
    return;
  }

  // Batch all DOM reads before any style or attribute writes.
  const active = getActiveDesktopNavItem(menu);
  let pill = menu.querySelector<HTMLElement>(".nav-flip-indicator");
  const nextRect = active ? measureNavItem(menu, active) : null;
  const liveFromRect =
    navAnim && pill ? measureNavItem(menu, pill) : prevNavRect;

  if (!active || !nextRect || nextRect.w === 0 || nextRect.h === 0) {
    stopNavAnim();
    delete menu.dataset.flipActive;
    if (pill) pill.style.opacity = "0";
    prevNavRect = null;
    return;
  }

  if (!pill) {
    pill = document.createElement("span");
    pill.className = "nav-flip-indicator";
    pill.setAttribute("aria-hidden", "true");
    menu.prepend(pill);
  }

  const indicator = pill;
  stopNavAnim();
  menu.dataset.flipActive = "true";
  indicator.style.transformOrigin = "top left";
  indicator.style.width = `${nextRect.w.toFixed(2)}px`;
  indicator.style.height = `${nextRect.h.toFixed(2)}px`;
  indicator.style.transform = `translate3d(${nextRect.x.toFixed(2)}px, ${nextRect.y.toFixed(2)}px, 0)`;
  indicator.style.opacity = "1";

  const needsFlip =
    liveFromRect &&
    !prefersReducedMotion() &&
    (Math.abs(liveFromRect.x - nextRect.x) > 0.5 ||
      Math.abs(liveFromRect.y - nextRect.y) > 0.5 ||
      Math.abs(liveFromRect.w - nextRect.w) > 0.5 ||
      Math.abs(liveFromRect.h - nextRect.h) > 0.5);

  if (needsFlip && liveFromRect) {
    const token = navToken;
    const dx = liveFromRect.x - nextRect.x;
    const dy = liveFromRect.y - nextRect.y;
    const sx = liveFromRect.w / nextRect.w;
    const sy = liveFromRect.h / nextRect.h;

    const trajectory = bakeSpringTrajectory(
      { x: dx, y: dy, sx, sy },
      { x: 0, y: 0, sx: 1, sy: 1 },
      SPRING_PRESETS.spatialFast
    );
    const keyframes: Keyframe[] = trajectory.samples.map((s, idx) => ({
      transform: formatGpuTransform(
        nextRect.x + s.x,
        nextRect.y + s.y,
        s.sx,
        s.sy
      ),
      offset: trajectory.offsets[idx],
    }));

    indicator.style.willChange = "transform";
    navAnim = runWaapi(indicator, keyframes, trajectory.durationMs, {
      fill: "forwards",
      onFinished: () => {
        if (navToken !== token) return;
        navAnim?.cancel();
        navAnim = null;
        indicator.style.willChange = "";
      },
    });
  } else {
    indicator.style.willChange = "";
  }

  prevNavRect = nextRect;
}

// ---- Tactile GPU WAAPI Spring Press-and-Hold for Interactive Surfaces ----
const PRESS_SELECTOR = [
  "m3e-button",
  "m3e-icon-button",
  "m3e-assist-chip",
  "m3e-card.music-button",
  "m3e-card.m3-card-host",
  "#post-fab",
  "m3e-fab:not(.post-fab-btn)",
  "a[data-site-brand]",
  ".pagefind-ui__button",
  "details:not(.callout) > summary",
  '.callout[data-collapsible="true"] > .callout-title',
  ".m3-flow-step",
  ".m3-flow-cycle",
  ".m3-dialog-bubble",
  "a[data-footnote-ref]",
  "a[data-footnote-backref]",
  "a.heading-link",
  ".music-link",
  ".toc-side nav a",
  ".toc-popover nav a",
  "abbr.custom-tooltip",
].join(", ");

const SUBTLE_PRESS_SELECTOR = [
  "m3e-card.m3-card-host",
  "a[data-site-brand]",
  "details:not(.callout) > summary",
  '.callout[data-collapsible="true"] > .callout-title',
  ".m3-flow-step",
  ".m3-flow-cycle",
  ".m3-dialog-bubble",
  ".toc-side nav a",
  ".toc-popover nav a",
].join(", ");

const NESTED_INTERACTIVE_SELECTOR =
  "a, button, m3e-button, m3e-icon-button, m3e-assist-chip, m3e-card.music-button, abbr.custom-tooltip";

type PressEntry = {
  anim: Animation | null;
  token: number;
};

const activePressEntries = new WeakMap<HTMLElement, PressEntry>();

function animatePress(el: HTMLElement, target: number): void {
  const existing = activePressEntries.get(el);
  if (prefersReducedMotion()) {
    if (existing) {
      existing.token += 1;
      existing.anim?.cancel();
      existing.anim = null;
    }
    el.style.scale = "";
    el.style.willChange = "";
    return;
  }

  // Sample live composited scale before cancelling so rapid reversals never snap.
  const startScale = existing?.anim
    ? parseScaleValue(getComputedStyle(el).scale)
    : parseScaleValue(el.style.scale);

  const entry: PressEntry = existing ?? { anim: null, token: 0 };
  entry.token += 1;
  const token = entry.token;
  entry.anim?.cancel();
  entry.anim = null;
  activePressEntries.set(el, entry);

  const trajectory = bakeSpringTrajectory(
    { s: startScale },
    { s: target },
    SPRING_PRESETS.press
  );
  const keyframes: Keyframe[] = trajectory.samples.map((s, idx) => ({
    scale: s.s.toFixed(4),
    offset: trajectory.offsets[idx],
  }));

  el.style.willChange = "scale";
  el.style.scale = "";

  const isRelease = Math.abs(target - 1) < 0.001;
  entry.anim = runWaapi(el, keyframes, trajectory.durationMs, {
    fill: "forwards",
    onFinished: () => {
      if (entry.token !== token) return;
      if (isRelease) {
        entry.anim?.cancel();
        entry.anim = null;
        el.style.scale = "";
        el.style.willChange = "";
      }
    },
  });
}

function getPressTarget(node: EventTarget | null): HTMLElement | null {
  if (!(node instanceof Element)) return null;
  const nestedInteractive = node.closest(NESTED_INTERACTIVE_SELECTOR);
  const el =
    nestedInteractive && nestedInteractive.matches(PRESS_SELECTOR)
      ? (nestedInteractive as HTMLElement)
      : node.closest<HTMLElement>(PRESS_SELECTOR);
  if (
    !el ||
    el.hasAttribute("disabled") ||
    el.getAttribute("aria-disabled") === "true"
  ) {
    return null;
  }
  return el;
}

let pressedEl: HTMLElement | null = null;
let pressStartX = 0;
let pressStartY = 0;
let pressPointerId: number | null = null;

const releasePress = () => {
  if (!pressedEl) return;
  const el = pressedEl;
  pressedEl = null;
  pressPointerId = null;
  delete el.dataset.pressed;
  animatePress(el, 1);
};

document.addEventListener("pointerdown", e => {
  if (e.button !== 0 || !e.isPrimary) return;
  const target = getPressTarget(e.target);
  if (!target) return;
  if (pressedEl && pressedEl !== target) releasePress();
  pressedEl = target;
  pressPointerId = e.pointerId;
  pressStartX = e.clientX;
  pressStartY = e.clientY;
  target.dataset.pressed = "true";
  if (!prefersReducedMotion()) {
    const scale = target.matches(SUBTLE_PRESS_SELECTOR) ? 0.985 : 0.955;
    animatePress(target, scale);
  }
});

document.addEventListener(
  "pointermove",
  e => {
    if (!pressedEl || e.pointerId !== pressPointerId) return;
    if (Math.hypot(e.clientX - pressStartX, e.clientY - pressStartY) > 10) {
      releasePress();
    }
  },
  { passive: true }
);

document.addEventListener("pointerup", releasePress);
document.addEventListener("pointercancel", releasePress);
document.addEventListener(
  "pointerleave",
  e => {
    if (!pressedEl) return;
    if (e.target === pressedEl || e.target === document.documentElement) {
      releasePress();
    }
  },
  { capture: true, passive: true }
);
window.addEventListener("blur", releasePress);
window.addEventListener("scroll", releasePress, { passive: true, capture: true });

// ---- Progressive Scroll Reveals for Article Components ----
const REVEAL_SELECTOR = [
  "#article .callout",
  "#article > blockquote",
  "#article .astro-code",
  "#article .table-wrapper",
  "#article .responsive-table",
  "#article details:not(.callout)",
  "#article section[data-footnotes] > ol > li",
  "m3e-card.music-button",
  "#article figure:not(.m3-flow)",
  "#article .m3-flow",
  "#article .m3-dialog",
  "#article ul.contains-task-list:not(li.task-list-item > ul)",
  ".toc-side > nav",
].join(", ");

let revealObserver: IntersectionObserver | null = null;

function disconnectReveals(): void {
  revealObserver?.disconnect();
  revealObserver = null;
}

function applyRevealState(
  el: HTMLElement,
  top: number,
  foldY: number,
  isSwap: boolean
): boolean {
  if (top > foldY) {
    el.dataset.reveal = "waiting";
    return true;
  }
  if (el.matches("m3e-card.music-button")) {
    if (isSwap) el.dataset.musicEnter = "swap";
    el.dataset.reveal = "in";
    return false;
  }
  if (el.matches(".toc-side > nav")) {
    if (isSwap) el.dataset.tocEnter = "swap";
    el.dataset.reveal = "in";
    return false;
  }
  el.dataset.reveal = isSwap ? "settled" : "in";
  return false;
}

function initScrollReveals(isSwap = false): void {
  disconnectReveals();

  const targets = Array.from(
    document.querySelectorAll<HTMLElement>(REVEAL_SELECTOR)
  );
  if (targets.length === 0) return;

  if (prefersReducedMotion() || !("IntersectionObserver" in window)) {
    for (const el of targets) {
      if (!el.dataset.reveal) el.dataset.reveal = "settled";
    }
    return;
  }

  // Batch all layout reads strictly before writing data-reveal attributes.
  const foldY = window.innerHeight * 0.96;
  const measurements = targets
    .filter(
      el => el.dataset.reveal !== "in" && el.dataset.reveal !== "settled"
    )
    .map(el => ({ el, top: el.getBoundingClientRect().top }));

  const pending: HTMLElement[] = [];
  for (const { el, top } of measurements) {
    if (applyRevealState(el, top, foldY, isSwap)) {
      pending.push(el);
    }
  }

  if (pending.length === 0) return;

  revealObserver = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting && entry.boundingClientRect.top > 0) continue;
        const el = entry.target as HTMLElement;
        el.dataset.reveal = "in";
        revealObserver?.unobserve(el);
      }
    },
    { rootMargin: "0px 0px -6% 0px", threshold: 0.01 }
  );

  for (const el of pending) {
    revealObserver.observe(el);
  }
}

// ---- Global Bottom-of-Site Background Pulse (Velocity-Gated WAAPI Wave) ----
const bottomPulseDetector = createBottomArrivalDetector();
const scrollVelocityTracker = createScrollVelocityTracker();
let bottomPulseAnim: Animation | null = null;
let bottomPulseToken = 0;
let bottomPulseFrame = 0;
let cleanupBottomPulseScroll: (() => void) | undefined;

function clearBottomPulse(): void {
  bottomPulseToken += 1;
  bottomPulseAnim?.cancel();
  bottomPulseAnim = null;
  const el = document.getElementById("bottom-pulse");
  if (el) el.style.willChange = "";
}

function triggerBottomPulse(intensity = 1): void {
  if (prefersReducedMotion()) return;
  const el = document.getElementById("bottom-pulse");
  if (!el) return;

  triggerHapticTick(8);
  const root = document.documentElement;
  const durationMs = readCssDurationMs("--duration-bottom-pulse", 580, root);
  const vh = window.innerHeight || 800;

  const live = bottomPulseAnim ? readLiveVisualState(el) : null;
  bottomPulseToken += 1;
  const token = bottomPulseToken;
  bottomPulseAnim?.cancel();
  bottomPulseAnim = null;

  const startY = live ? live.y : vh * 0.82;
  const startSy = live ? live.sy : 0.88;
  const startO = live
    ? Math.max(live.o, 0.72 * intensity)
    : 0.82 * intensity;
  const endY = -vh * 1.04;
  const peakO = Math.min(1, Math.max(0.55, intensity));
  const tailO = Number((0.92 * peakO).toFixed(3));

  const keyframes: Keyframe[] = [
    {
      opacity: startO.toFixed(3),
      transform: `translate3d(0, ${startY.toFixed(2)}px, 0) scaleY(${startSy.toFixed(3)})`,
      offset: 0,
    },
    {
      opacity: peakO.toFixed(3),
      offset: 0.12,
    },
    {
      opacity: tailO,
      offset: 0.76,
    },
    {
      opacity: "0",
      transform: `translate3d(0, ${endY.toFixed(2)}px, 0) scaleY(1.1)`,
      offset: 1,
    },
  ];

  el.style.willChange = "transform, opacity";
  bottomPulseAnim = runWaapi(el, keyframes, durationMs, {
    fill: "none",
    easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
    onFinished: () => {
      if (bottomPulseToken !== token) return;
      bottomPulseAnim = null;
      el.style.willChange = "";
    },
    onCancel: () => {
      if (bottomPulseToken !== token) return;
      bottomPulseAnim = null;
      el.style.willChange = "";
    },
  });
}

function checkBottomPulse(primeOnly = false): void {
  const progress = readScrollProgress();
  const velocityPxPerMs = scrollVelocityTracker.getPeak(performance.now());
  const result = bottomPulseDetector.update(progress, {
    primeOnly,
    velocityPxPerMs,
  });
  if (result.triggered) {
    triggerBottomPulse(result.intensity);
  }
}

function onBottomPulseScrollMetric(): void {
  scrollVelocityTracker.record(readCurrentScrollTop(), performance.now());
  if (!bottomPulseFrame) {
    bottomPulseFrame = requestAnimationFrame(() => {
      bottomPulseFrame = 0;
      checkBottomPulse(false);
    });
  }
}

function initBottomPulse(): void {
  cleanupBottomPulseScroll?.();
  if (bottomPulseFrame) {
    cancelAnimationFrame(bottomPulseFrame);
    bottomPulseFrame = 0;
  }
  clearBottomPulse();
  bottomPulseDetector.reset();
  scrollVelocityTracker.reset();
  scrollVelocityTracker.record(readCurrentScrollTop(), performance.now());
  checkBottomPulse(true);
  cleanupBottomPulseScroll = subscribeScrollMetrics(onBottomPulseScrollMetric);
}

// ---- Subtle Magnetic Cursor Pull for BackToTopButton (#post-fab) ----
const finePointerMedia = window.matchMedia("(hover: hover) and (pointer: fine)");
let magnetAnim: Animation | null = null;
let magnetToken = 0;
let magnetLastX = 0;
let magnetLastY = 0;
let cleanupMagnet: (() => void) | undefined;

function clearMagnet(el: HTMLElement | null): void {
  magnetToken += 1;
  magnetAnim?.cancel();
  magnetAnim = null;
  magnetLastX = 0;
  magnetLastY = 0;
  if (el) {
    el.style.transform = "";
    el.style.willChange = "";
  }
}

function springFabMagnet(
  fab: HTMLElement,
  tx: number,
  ty: number,
  config: SpringConfig,
  clearOnFinish: boolean
): void {
  const live = magnetAnim
    ? readLiveVisualState(fab)
    : { x: 0, y: 0, sx: 1, sy: 1, o: 1 };
  magnetToken += 1;
  const token = magnetToken;
  magnetAnim?.cancel();
  magnetAnim = null;
  magnetLastX = tx;
  magnetLastY = ty;

  const trajectory = bakeSpringTrajectory(
    { x: live.x, y: live.y },
    { x: tx, y: ty },
    config
  );
  if (trajectory.durationMs === 0) {
    if (clearOnFinish) {
      fab.style.transform = "";
      fab.style.willChange = "";
    }
    return;
  }

  const keyframes: Keyframe[] = trajectory.samples.map((s, idx) => ({
    transform: `translate3d(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px, 0)`,
    offset: trajectory.offsets[idx],
  }));

  fab.style.willChange = "transform";
  magnetAnim = runWaapi(fab, keyframes, trajectory.durationMs, {
    fill: "forwards",
    onFinished: () => {
      if (magnetToken !== token) return;
      if (clearOnFinish) {
        magnetAnim?.cancel();
        magnetAnim = null;
        fab.style.transform = "";
        fab.style.willChange = "";
      }
    },
  });
}

function initMagneticFab(): void {
  cleanupMagnet?.();
  cleanupMagnet = undefined;

  const fab = document.getElementById("post-fab");
  if (!fab) return;

  const onPointerMove = (e: PointerEvent) => {
    if (
      e.pointerType === "touch" ||
      !finePointerMedia.matches ||
      prefersReducedMotion() ||
      !fab.hasAttribute("data-visible")
    ) {
      return;
    }
    const live = magnetAnim ? readLiveVisualState(fab) : { x: 0, y: 0 };
    const rect = fab.getBoundingClientRect();
    const { x: tx, y: ty } = computeMagneticPull(e.clientX, e.clientY, {
      left: rect.left - live.x,
      top: rect.top - live.y,
      width: rect.width,
      height: rect.height,
    });
    if (magnetAnim && Math.hypot(tx - magnetLastX, ty - magnetLastY) < 0.4) {
      return;
    }
    springFabMagnet(fab, tx, ty, SPRING_PRESETS.spatialFast, false);
  };

  const onPointerLeave = () => {
    if (!magnetAnim) return;
    if (prefersReducedMotion()) {
      clearMagnet(fab);
      return;
    }
    springFabMagnet(fab, 0, 0, SPRING_PRESETS.press, true);
  };

  fab.addEventListener("pointermove", onPointerMove, { passive: true });
  fab.addEventListener("pointerleave", onPointerLeave, { passive: true });
  fab.addEventListener("pointercancel", onPointerLeave, { passive: true });

  cleanupMagnet = () => {
    clearMagnet(fab);
    fab.removeEventListener("pointermove", onPointerMove);
    fab.removeEventListener("pointerleave", onPointerLeave);
    fab.removeEventListener("pointercancel", onPointerLeave);
  };
}

document.addEventListener("astro:before-swap", () => {
  const menu = document.getElementById("menu-items");
  const pill = menu?.querySelector<HTMLElement>(".nav-flip-indicator") ?? null;
  const active =
    menu && desktopNavMedia.matches ? getActiveDesktopNavItem(menu) : null;
  prevNavRect =
    menu && navAnim && pill
      ? measureNavItem(menu, pill)
      : menu && active
        ? measureNavItem(menu, active)
        : null;
  stopNavAnim();
  disconnectReveals();
  releasePress();
  cleanupBottomPulseScroll?.();
  cleanupBottomPulseScroll = undefined;
  clearBottomPulse();
  cleanupMagnet?.();
  cleanupMagnet = undefined;
});

// Run inside the ViewTransition update callback so new-page snapshots already have final reveal states.
document.addEventListener("astro:after-swap", () => {
  initScrollReveals(true);
});

document.addEventListener("astro:page-load", () => {
  const isNavigated = document.documentElement.hasAttribute("data-navigated");
  initScrollReveals(isNavigated);
  initBottomPulse();
  initMagneticFab();
  requestAnimationFrame(() => {
    syncHeaderFlipNav();
  });
});

window.addEventListener("resize", () => {
  if (desktopNavMedia.matches) {
    syncHeaderFlipNav();
  }
});
desktopNavMedia.addEventListener("change", syncHeaderFlipNav);
initScrollReveals(false);
initBottomPulse();
initMagneticFab();
requestAnimationFrame(() => {
  syncHeaderFlipNav();
});
