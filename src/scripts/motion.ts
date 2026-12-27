import { prefersReducedMotion, triggerHapticTick } from "@/utils/client";
import {
  SPRING_PRESETS,
  bakeCircularWipeTrajectory,
  bakeCloseTrajectory,
  bakeShapeMorphTrajectory,
  bakeSpringTrajectory,
  buildMorphPolygonString,
  computeFlipDelta,
  computeMagneticPull,
  computeScrollRubberBand,
  computeSqueezeTargets,
  formatGpuTransform,
  parseMatrixTransform,
  parseScaleValue,
  rubberBand,
  shouldDismissGesture,
  type GpuVisualState,
  type RectLike,
  type SpringConfig,
  type SpringState,
} from "@/utils/motion";
import { ensures, invariant, isNonEmptyRect, requires } from "@/utils/contract";
import { createPressFsm } from "@/utils/overlayFsm";
import {
  DEFAULT_PROGRAMMATIC_SUPPRESS_MS,
  computeScrollProgress,
  createBottomArrivalDetector,
  createManualScrollGate,
  createScrollVelocityTracker,
  type ScrollProgressResult,
} from "@/utils/scrollProgress";

export type { GpuVisualState };

export type WaapiGroup = {
  cancel: () => void;
  finished: Promise<void>;
};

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

export function subscribeScrollMetrics(
  listener: (event: Event) => void
): () => void {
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

function clampOpacity(value: number): string {
  return Math.max(0, Math.min(1, value)).toFixed(3);
}

export function runWaapi(
  el: HTMLElement,
  keyframes: Keyframe[] | PropertyIndexedKeyframes,
  durationMs: number,
  options?: {
    fill?: FillMode;
    easing?: string;
    delay?: number;
    iterations?: number;
    pseudoElement?: string;
    onFinished?: () => void;
    onCancel?: () => void;
  }
): Animation | null {
  const hasKeyframes = Array.isArray(keyframes)
    ? keyframes.length >= 2
    : Object.keys(keyframes).length > 0;
  if (durationMs <= 0 || !hasKeyframes || typeof el.animate !== "function") {
    options?.onFinished?.();
    return null;
  }
  const effectOptions: KeyframeAnimationOptions = {
    duration: durationMs,
    easing: options?.easing ?? "linear",
    fill: options?.fill ?? "forwards",
    delay: options?.delay ?? 0,
    iterations: options?.iterations ?? 1,
  };
  if (options?.pseudoElement) {
    effectOptions.pseudoElement = options.pseudoElement;
  }
  const anim = el.animate(keyframes, effectOptions);
  if (options?.onFinished) {
    anim.finished.then(options.onFinished, () => {
      options?.onCancel?.();
    });
  }
  return anim;
}

export function playRadialWipe(
  el: HTMLElement,
  originX: number,
  originY: number,
  endRadius: number,
  options?: {
    config?: SpringConfig;
    pseudoElement?: string;
    fill?: FillMode;
    onFinished?: () => void;
    onCancel?: () => void;
  }
): Animation | null {
  if (endRadius <= 0) {
    options?.onFinished?.();
    return null;
  }
  const plan = bakeCircularWipeTrajectory(
    originX,
    originY,
    endRadius,
    options?.config ?? SPRING_PRESETS.effectsDefault
  );
  const frames: Keyframe[] = plan.clipPaths.map((clipPath, idx) => ({
    clipPath,
    offset: plan.offsets[idx],
  }));
  return runWaapi(el, frames, plan.durationMs, {
    easing: "linear",
    fill: options?.fill ?? "forwards",
    pseudoElement: options?.pseudoElement,
    onFinished: options?.onFinished,
    onCancel: options?.onCancel,
  });
}

function buildWaapiGroup(
  anims: Animation[],
  onFinished?: () => void,
  onCancel?: () => void
): WaapiGroup | null {
  if (anims.length === 0) {
    onFinished?.();
    return null;
  }
  let cancelled = false;
  const finished = Promise.all(anims.map(a => a.finished)).then(
    () => undefined
  );
  finished.then(
    () => {
      if (!cancelled) onFinished?.();
    },
    () => {
      if (!cancelled) onCancel?.();
    }
  );
  return {
    cancel: () => {
      cancelled = true;
      for (const anim of anims) anim.cancel();
    },
    finished,
  };
}

function toSpringTrack<K extends string>(
  initial: Record<K, SpringState | number>
): Record<K, SpringState | number> {
  return initial;
}

function toSpatialFrames(spatial: {
  samples: Array<{ x: number; y: number; sx: number; sy: number }>;
  offsets: number[];
}): Keyframe[] {
  return spatial.samples.map((s, idx) => ({
    transform: formatGpuTransform(s.x, s.y, s.sx, s.sy),
    offset: spatial.offsets[idx],
  }));
}

function toOpacityFrames(effects: {
  samples: Array<{ o: number }>;
  offsets: number[];
}): Keyframe[] {
  return effects.samples.map((s, idx) => ({
    opacity: clampOpacity(s.o),
    offset: effects.offsets[idx],
  }));
}

export function playGpuSpring(
  el: HTMLElement,
  initial: Record<keyof GpuVisualState, SpringState | number>,
  target: GpuVisualState,
  config: SpringConfig = SPRING_PRESETS.spatialFast,
  options?: {
    includeOpacity?: boolean;
    effectsConfig?: SpringConfig;
    fill?: FillMode;
    onFinished?: () => void;
  }
): WaapiGroup | null {
  const fill = options?.fill ?? "forwards";
  const anims: Animation[] = [];

  const spatial = bakeSpringTrajectory(
    toSpringTrack({
      x: initial.x,
      y: initial.y,
      sx: initial.sx,
      sy: initial.sy,
    }),
    { x: target.x, y: target.y, sx: target.sx, sy: target.sy },
    config
  );
  const spatialAnim = runWaapi(
    el,
    toSpatialFrames(spatial),
    spatial.durationMs,
    {
      fill,
    }
  );
  if (spatialAnim) anims.push(spatialAnim);

  if (options?.includeOpacity ?? true) {
    const effects = bakeSpringTrajectory(
      toSpringTrack({ o: initial.o }),
      { o: target.o },
      options?.effectsConfig ?? SPRING_PRESETS.effectsFast
    );
    const effectsAnim = runWaapi(
      el,
      toOpacityFrames(effects),
      effects.durationMs,
      { fill }
    );
    if (effectsAnim) anims.push(effectsAnim);
  }

  return buildWaapiGroup(anims, options?.onFinished);
}

export function playGpuClose(
  el: HTMLElement,
  start: GpuVisualState,
  target: { x?: number; y: number; sx: number; sy: number; o?: number },
  durationMs: number,
  options?: {
    effectsConfig?: SpringConfig;
    onFinished?: () => void;
  }
): WaapiGroup | null {
  const anims: Animation[] = [];
  const spatial = bakeCloseTrajectory(start, target, durationMs);
  const spatialAnim = runWaapi(
    el,
    toSpatialFrames(spatial),
    spatial.durationMs,
    {
      fill: "forwards",
    }
  );
  if (spatialAnim) anims.push(spatialAnim);

  const effects = bakeSpringTrajectory(
    { o: start.o },
    { o: target.o ?? 0 },
    options?.effectsConfig ?? SPRING_PRESETS.effectsFast
  );
  const effectsDuration =
    durationMs > 0
      ? Math.min(effects.durationMs, Math.max(durationMs, 140))
      : effects.durationMs;
  const effectsAnim = runWaapi(el, toOpacityFrames(effects), effectsDuration, {
    fill: "forwards",
  });
  if (effectsAnim) anims.push(effectsAnim);

  return buildWaapiGroup(anims, options?.onFinished);
}

export function playFlipEntrance(
  el: HTMLElement,
  fromRect: RectLike,
  config: SpringConfig = SPRING_PRESETS.spatialDefault
): () => void {
  if (prefersReducedMotion()) return () => {};
  const lastRect = el.getBoundingClientRect();
  if (!isNonEmptyRect(fromRect) || !isNonEmptyRect(lastRect)) return () => {};
  requires(
    isNonEmptyRect(fromRect) && isNonEmptyRect(lastRect),
    "playFlipEntrance requires non-empty source and target rects"
  );

  const delta = computeFlipDelta(fromRect, lastRect);
  // Keep dock expansion subtle and grounded instead of flying across the page.
  const startX = Math.max(-160, Math.min(160, delta.dx * 0.25));
  const startY = Math.max(-28, Math.min(44, delta.dy * 0.12 + 24));
  const startSx = Math.max(0.86, Math.min(1, delta.sx * 0.5 + 0.5));
  const startSy = Math.max(0.86, Math.min(1, delta.sy * 0.5 + 0.5));

  el.style.willChange = "transform";
  let cancelled = false;
  let anim: WaapiGroup | null = null;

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
      if (
        Math.abs(e.clientY - startY) < 8 ||
        Math.abs(rawDx) > Math.abs(e.clientY - startY)
      ) {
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
      surface.style.transform = preserveTransformOnDismiss
        ? `translate3d(0, ${finalOffset.toFixed(2)}px, 0)`
        : "";
      if (!preserveTransformOnDismiss) surface.style.willChange = "";
      currentOffset = 0;
      pendingVisualY = 0;
      triggerHapticTick();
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
    requires(
      isNonEmptyRect({ width: nextRect.w, height: nextRect.h }),
      "syncHeaderFlipNav requires non-empty target rect"
    );
    const token = navToken;
    const trajectory = bakeSpringTrajectory(
      {
        x: liveFromRect.x - nextRect.x,
        y: liveFromRect.y - nextRect.y,
        sx: liveFromRect.w / nextRect.w,
        sy: liveFromRect.h / nextRect.h,
      },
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

// ---- Tactile GPU WAAPI Press-and-Hold & Connected Group Squeeze ----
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
  ".app-prose a:not(.music-button)",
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

const SQUEEZE_GROUP_SELECTOR = "[data-md3-squeeze-group], m3e-chip-set";
const SQUEEZE_ITEM_SELECTOR =
  "m3e-button, m3e-icon-button, m3e-assist-chip, button";

type WaapiEntry = {
  anim: Animation | null;
  token: number;
};

const pressFsm = createPressFsm();
const activePressEntries = new WeakMap<HTMLElement, WaapiEntry>();
const activeSqueezeEntries = new WeakMap<HTMLElement, WaapiEntry>();
const activeSqueezeElements = new Set<HTMLElement>();

function resetWaapiEntry(
  entries: WeakMap<HTMLElement, WaapiEntry>,
  el: HTMLElement,
  clearStyle: "scale" | "transform"
): void {
  const existing = entries.get(el);
  if (existing) {
    existing.token += 1;
    existing.anim?.cancel();
    existing.anim = null;
  }
  if (clearStyle === "scale") {
    el.style.scale = "";
  } else {
    el.style.transform = "";
  }
  el.style.willChange = "";
}

function animatePress(
  el: HTMLElement,
  target: number,
  onSettled?: () => void
): void {
  ensures(
    target >= 0.955 && target <= 1,
    `animatePress target scale out of bounds: ${target}`
  );
  const existing = activePressEntries.get(el);
  if (prefersReducedMotion()) {
    resetWaapiEntry(activePressEntries, el, "scale");
    onSettled?.();
    return;
  }

  const startScale = existing?.anim
    ? parseScaleValue(getComputedStyle(el).scale)
    : parseScaleValue(el.style.scale);

  const entry: WaapiEntry = existing ?? { anim: null, token: 0 };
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
        onSettled?.();
      }
    },
    onCancel: () => {
      if (entry.token !== token) return;
      if (isRelease) {
        entry.anim = null;
        el.style.scale = "";
        el.style.willChange = "";
        onSettled?.();
      }
    },
  });
}

function animateSqueeze(
  el: HTMLElement,
  targetX: number,
  targetSx: number,
  isRelease: boolean
): void {
  const existing = activeSqueezeEntries.get(el);
  if (prefersReducedMotion()) {
    resetWaapiEntry(activeSqueezeEntries, el, "transform");
    return;
  }

  const live = existing?.anim ? readLiveVisualState(el) : { x: 0, sx: 1 };
  const entry: WaapiEntry = existing ?? { anim: null, token: 0 };
  entry.token += 1;
  const token = entry.token;
  entry.anim?.cancel();
  entry.anim = null;
  activeSqueezeEntries.set(el, entry);

  const trajectory = bakeSpringTrajectory(
    { x: live.x, sx: live.sx },
    { x: targetX, sx: targetSx },
    SPRING_PRESETS.spatialFast
  );
  if (trajectory.durationMs === 0) {
    if (isRelease) {
      el.style.transform = "";
      el.style.willChange = "";
    }
    return;
  }

  const keyframes: Keyframe[] = trajectory.samples.map((s, idx) => ({
    transform: formatGpuTransform(s.x, 0, s.sx, 1),
    offset: trajectory.offsets[idx],
  }));

  el.style.willChange = "transform";
  entry.anim = runWaapi(el, keyframes, trajectory.durationMs, {
    fill: "forwards",
    onFinished: () => {
      if (entry.token !== token) return;
      if (isRelease) {
        entry.anim?.cancel();
        entry.anim = null;
        el.style.transform = "";
        el.style.willChange = "";
      }
    },
    onCancel: () => {
      if (entry.token !== token) return;
      if (isRelease) {
        entry.anim = null;
        el.style.transform = "";
        el.style.willChange = "";
      }
    },
  });
}

function releaseSqueezeGroup(immediate = false): void {
  if (activeSqueezeElements.size === 0) return;
  for (const el of activeSqueezeElements) {
    if (immediate) {
      resetWaapiEntry(activeSqueezeEntries, el, "transform");
    } else {
      animateSqueeze(el, 0, 1, true);
    }
  }
  activeSqueezeElements.clear();
}

function triggerSqueezeGroup(pressItem: HTMLElement): void {
  if (prefersReducedMotion()) return;
  const squeezeTarget = pressItem.matches(SQUEEZE_ITEM_SELECTOR)
    ? pressItem
    : pressItem.closest<HTMLElement>(SQUEEZE_ITEM_SELECTOR);
  if (!squeezeTarget || squeezeTarget.closest("m3e-menu")) return;

  const group = squeezeTarget.closest<HTMLElement>(SQUEEZE_GROUP_SELECTOR);
  if (!group) return;

  const candidates = Array.from(
    group.querySelectorAll<HTMLElement>(SQUEEZE_ITEM_SELECTOR)
  ).filter(el => !el.closest("m3e-menu"));

  // Batch layout reads before starting WAAPI group displacement.
  const visible = candidates
    .map(el => {
      const r = el.getBoundingClientRect();
      const liveX = activeSqueezeEntries.get(el)?.anim
        ? readLiveVisualState(el).x
        : 0;
      return {
        el,
        rect: {
          left: r.left - liveX,
          top: r.top,
          width: r.width,
          height: r.height,
        },
      };
    })
    .filter(item => item.rect.width > 0 && item.rect.height > 0);

  const activeIndex = visible.findIndex(item => item.el === squeezeTarget);
  if (activeIndex === -1 || visible.length < 2) return;

  const targets = computeSqueezeTargets(
    visible.map(item => item.rect),
    activeIndex
  );
  if (!targets.some(t => t.x !== 0)) return;

  releaseSqueezeGroup();
  for (let i = 0; i < visible.length; i++) {
    const t = targets[i];
    if (t.x === 0 && Math.abs(t.sx - 1) < 0.001) continue;
    activeSqueezeElements.add(visible[i].el);
    animateSqueeze(visible[i].el, t.x, t.sx, false);
  }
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

const releasePress = (immediate = false) => {
  releaseSqueezeGroup(immediate);
  if (!pressedEl) {
    if (immediate) pressFsm.transition("FORCE_IDLE");
    return;
  }
  const el = pressedEl;
  pressedEl = null;
  pressPointerId = null;
  delete el.dataset.pressed;

  if (immediate) {
    resetWaapiEntry(activePressEntries, el, "scale");
    pressFsm.transition("FORCE_IDLE");
    return;
  }

  const releaseTx = pressFsm.transition("RELEASE");
  const releaseGen = releaseTx.generation;
  animatePress(el, 1, () => {
    pressFsm.transition("SETTLED", releaseGen);
  });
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
  pressFsm.transition("POINTER_DOWN");
  target.dataset.pressed = "true";
  if (!prefersReducedMotion()) {
    const scale = target.matches(SUBTLE_PRESS_SELECTOR) ? 0.985 : 0.955;
    animatePress(target, scale);
    triggerSqueezeGroup(target);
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

document.addEventListener("pointerup", () => releasePress());
document.addEventListener("pointercancel", () => releasePress());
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
window.addEventListener("blur", () => releasePress());
window.addEventListener("scroll", () => releasePress(), {
  passive: true,
  capture: true,
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) releasePress(true);
});

// ---- Expressive Shape Morphing (MusicButton / MusicPlayer Cookie_8) ----
type MorphEntry = {
  targetProgress: number;
  morphStartProgress: number;
  morphStartTimeMs: number;
  samples: number[];
  durationMs: number;
  morphAnim: Animation | null;
  spinAnim: Animation | null;
  counterSpinAnim: Animation | null;
  morphToken: number;
  spinToken: number;
};

type SharedMorphTimeline = {
  state: string;
  targetProgress: number;
  startProgress: number;
  startTimeMs: number;
  durationMs: number;
  offsets: number[];
  samples: number[];
  spinStartTimeMs: number | null;
  spinStartDeg: number;
};

const MORPH_SPIN_PERIOD_MS = 12000;
const morphEntries = new WeakMap<HTMLElement, MorphEntry>();
let sharedMorphTimeline: SharedMorphTimeline | null = null;
let morphObserver: MutationObserver | null = null;
let observedMorphBody: HTMLElement | null = null;
let playerMorphSyncToken = 0;

function resolveMorphTargetProgress(state: string): number {
  if (state === "playing") return 1;
  if (state === "loading") return 0.58;
  return 0;
}

function sampleClampedMorphProgress(
  samples: number[],
  fallback: number,
  ratio: number
): number {
  const idx = Math.min(
    samples.length - 1,
    Math.round(ratio * (samples.length - 1))
  );
  const sample = samples[idx];
  return Number.isFinite(sample)
    ? Math.max(-0.15, Math.min(1.15, sample))
    : fallback;
}

function readLiveMorphProgress(entry: MorphEntry | undefined): number {
  if (!entry) return 0;
  if (!entry.morphAnim || entry.durationMs <= 0 || entry.samples.length === 0) {
    return entry.targetProgress;
  }
  const rawAnimTime = entry.morphAnim.currentTime;
  const elapsedFallback = Math.max(
    0,
    performance.now() - entry.morphStartTimeMs
  );
  const t =
    typeof rawAnimTime === "number" && Number.isFinite(rawAnimTime)
      ? rawAnimTime > 0 || elapsedFallback < 16
        ? rawAnimTime
        : elapsedFallback
      : elapsedFallback;
  if (!Number.isFinite(t)) return entry.morphStartProgress;
  const ratio = Math.max(0, Math.min(1, t / entry.durationMs));
  return sampleClampedMorphProgress(entry.samples, entry.targetProgress, ratio);
}

function readTimelineProgress(
  timeline: SharedMorphTimeline,
  nowMs: number
): number {
  if (timeline.durationMs <= 0 || timeline.samples.length === 0) {
    return timeline.targetProgress;
  }
  const ratio = Math.max(
    0,
    Math.min(1, (nowMs - timeline.startTimeMs) / timeline.durationMs)
  );
  return sampleClampedMorphProgress(
    timeline.samples,
    timeline.targetProgress,
    ratio
  );
}

function readRotationDeg(el: HTMLElement): number {
  const raw = getComputedStyle(el).transform;
  if (!raw || raw === "none" || !raw.startsWith("matrix(")) return 0;
  const end = raw.lastIndexOf(")");
  const vals = raw
    .slice(7, end)
    .split(",")
    .map(v => Number.parseFloat(v.trim()));
  if (
    vals.length !== 6 ||
    !Number.isFinite(vals[0]) ||
    !Number.isFinite(vals[1])
  ) {
    return 0;
  }
  const deg = (Math.atan2(vals[1], vals[0]) * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

function ensureMorphEntry(el: HTMLElement): MorphEntry {
  const existing = morphEntries.get(el);
  if (existing) return existing;
  const entry: MorphEntry = {
    targetProgress: 0,
    morphStartProgress: 0,
    morphStartTimeMs: 0,
    samples: [],
    durationMs: 0,
    morphAnim: null,
    spinAnim: null,
    counterSpinAnim: null,
    morphToken: 0,
    spinToken: 0,
  };
  morphEntries.set(el, entry);
  return entry;
}

function getPlayerPlayElements(player: HTMLElement | null): {
  base: HTMLElement | null;
  wrapper: HTMLElement | null;
} {
  const playBtn = player?.querySelector<HTMLElement>("#music-play");
  return {
    base: playBtn?.shadowRoot?.querySelector<HTMLElement>(".base") ?? null,
    wrapper:
      playBtn?.shadowRoot?.querySelector<HTMLElement>(".wrapper") ?? null,
  };
}

function readFirstRefProgress(referenceEls: HTMLElement[]): number {
  for (const ref of referenceEls) {
    const refEntry = morphEntries.get(ref);
    if (refEntry) return readLiveMorphProgress(refEntry);
  }
  return 0;
}

function resolveSharedSpinAnchor(
  state: string,
  referenceEls: HTMLElement[],
  nowMs: number
): { spinStartTimeMs: number | null; spinStartDeg: number } {
  if (state !== "playing") return { spinStartTimeMs: null, spinStartDeg: 0 };
  if (
    sharedMorphTimeline?.spinStartTimeMs !== null &&
    sharedMorphTimeline?.spinStartTimeMs !== undefined
  ) {
    return {
      spinStartTimeMs: sharedMorphTimeline.spinStartTimeMs,
      spinStartDeg: sharedMorphTimeline.spinStartDeg,
    };
  }
  for (const ref of referenceEls) {
    const deg = readRotationDeg(ref);
    if (deg > 0.01) return { spinStartTimeMs: nowMs, spinStartDeg: deg };
  }
  return { spinStartTimeMs: nowMs, spinStartDeg: 0 };
}

function ensureSharedMorphTimeline(
  state: string,
  referenceEls: HTMLElement[],
  nowMs: number
): SharedMorphTimeline {
  const nextTarget = resolveMorphTargetProgress(state);
  if (
    sharedMorphTimeline &&
    sharedMorphTimeline.state === state &&
    Math.abs(sharedMorphTimeline.targetProgress - nextTarget) <= 0.002
  ) {
    return sharedMorphTimeline;
  }

  const liveProgress = sharedMorphTimeline
    ? readTimelineProgress(sharedMorphTimeline, nowMs)
    : readFirstRefProgress(referenceEls);
  const baked = bakeSpringTrajectory(
    { p: liveProgress },
    { p: nextTarget },
    SPRING_PRESETS.spatialDefault
  );
  const { spinStartTimeMs, spinStartDeg } = resolveSharedSpinAnchor(
    state,
    referenceEls,
    nowMs
  );

  sharedMorphTimeline = {
    state,
    targetProgress: nextTarget,
    startProgress: liveProgress,
    startTimeMs: nowMs,
    durationMs: baked.durationMs,
    offsets: baked.offsets,
    samples: baked.samples.map(s => s.p),
    spinStartTimeMs,
    spinStartDeg,
  };
  return sharedMorphTimeline;
}

function syncMorphWillChange(el: HTMLElement, entry: MorphEntry): void {
  const morphing = Boolean(entry.morphAnim);
  const spinning = Boolean(entry.spinAnim);
  if (morphing && spinning) {
    el.style.willChange = "clip-path, transform";
  } else if (morphing) {
    el.style.willChange = "clip-path";
  } else if (spinning) {
    el.style.willChange = "transform";
  } else {
    el.style.willChange = "";
  }
}

function startInfiniteMorphSpin(
  el: HTMLElement,
  entry: MorphEntry,
  counterEl?: HTMLElement | null,
  sharedSpin?: { startTimeMs: number; startDeg: number } | null
): void {
  if (entry.spinAnim?.effect?.getTiming().iterations === Infinity) return;
  entry.spinToken += 1;
  const startDeg = sharedSpin ? sharedSpin.startDeg : readRotationDeg(el);
  entry.spinAnim?.cancel();
  entry.counterSpinAnim?.cancel();
  entry.spinAnim = runWaapi(
    el,
    [
      { transform: `rotate(${startDeg.toFixed(1)}deg)` },
      { transform: `rotate(${(startDeg + 360).toFixed(1)}deg)` },
    ],
    MORPH_SPIN_PERIOD_MS,
    { fill: "none", iterations: Infinity }
  );
  syncMorphWillChange(el, entry);
  if (counterEl) {
    counterEl.style.willChange = "transform";
    entry.counterSpinAnim = runWaapi(
      counterEl,
      [
        { transform: `rotate(${(-startDeg).toFixed(1)}deg)` },
        { transform: `rotate(${(-(startDeg + 360)).toFixed(1)}deg)` },
      ],
      MORPH_SPIN_PERIOD_MS,
      { fill: "none", iterations: Infinity }
    );
  } else {
    entry.counterSpinAnim = null;
  }
  if (!sharedSpin) return;
  const phaseMs =
    Math.max(0, performance.now() - sharedSpin.startTimeMs) %
    MORPH_SPIN_PERIOD_MS;
  if (phaseMs <= 0) return;
  if (entry.spinAnim) entry.spinAnim.currentTime = phaseMs;
  if (entry.counterSpinAnim) entry.counterSpinAnim.currentTime = phaseMs;
}

function syncMorphSpin(
  el: HTMLElement,
  entry: MorphEntry,
  isPlaying: boolean,
  counterEl?: HTMLElement | null,
  sharedSpin?: { startTimeMs: number; startDeg: number } | null
): void {
  if (prefersReducedMotion()) {
    entry.spinToken += 1;
    entry.spinAnim?.cancel();
    entry.counterSpinAnim?.cancel();
    entry.spinAnim = null;
    entry.counterSpinAnim = null;
    el.style.transform = "";
    syncMorphWillChange(el, entry);
    if (counterEl) {
      counterEl.style.transform = "";
      counterEl.style.willChange = "";
    }
    return;
  }

  if (isPlaying) {
    startInfiniteMorphSpin(el, entry, counterEl, sharedSpin);
    return;
  }

  if (!entry.spinAnim) return;
  entry.spinToken += 1;
  const spinToken = entry.spinToken;
  const liveDeg = readRotationDeg(el);
  entry.spinAnim.cancel();
  entry.counterSpinAnim?.cancel();
  entry.spinAnim = null;
  entry.counterSpinAnim = null;

  const endDeg = liveDeg > 180 ? 360 : 0;
  const trajectory = bakeSpringTrajectory(
    { r: liveDeg },
    { r: endDeg },
    SPRING_PRESETS.spatialDefault
  );
  if (trajectory.durationMs === 0) {
    el.style.transform = "";
    syncMorphWillChange(el, entry);
    if (counterEl) {
      counterEl.style.transform = "";
      counterEl.style.willChange = "";
    }
    return;
  }

  const frames = trajectory.samples.map((s, idx) => ({
    transform: `rotate(${s.r.toFixed(2)}deg)`,
    offset: trajectory.offsets[idx],
  }));
  entry.spinAnim = runWaapi(el, frames, trajectory.durationMs, {
    fill: "forwards",
    onFinished: () => {
      if (entry.spinToken !== spinToken) return;
      entry.spinAnim?.cancel();
      entry.spinAnim = null;
      el.style.transform = "";
      syncMorphWillChange(el, entry);
    },
  });
  syncMorphWillChange(el, entry);

  if (counterEl) {
    counterEl.style.willChange = "transform";
    const counterFrames = trajectory.samples.map((s, idx) => ({
      transform: `rotate(${(-s.r).toFixed(2)}deg)`,
      offset: trajectory.offsets[idx],
    }));
    entry.counterSpinAnim = runWaapi(
      counterEl,
      counterFrames,
      trajectory.durationMs,
      {
        fill: "forwards",
        onFinished: () => {
          if (entry.spinToken !== spinToken) return;
          entry.counterSpinAnim?.cancel();
          entry.counterSpinAnim = null;
          counterEl.style.transform = "";
          counterEl.style.willChange = "";
        },
      }
    );
  }
}

function resolveMorphTrajectory(
  existing: MorphEntry | undefined,
  nextTarget: number,
  cornerRatio: number,
  matchedShared: SharedMorphTimeline | null,
  nowMs: number
) {
  const startTimeMs = matchedShared ? matchedShared.startTimeMs : nowMs;
  if (matchedShared) {
    return {
      startTimeMs,
      startProgress: matchedShared.startProgress,
      samples: matchedShared.samples,
      offsets: matchedShared.offsets,
      durationMs: matchedShared.durationMs,
      clipPaths: matchedShared.samples.map(p =>
        buildMorphPolygonString(p, { cornerRatio })
      ),
    };
  }
  const startProgress = readLiveMorphProgress(existing);
  const traj = bakeShapeMorphTrajectory(
    startProgress,
    nextTarget,
    SPRING_PRESETS.spatialDefault,
    { cornerRatio }
  );
  return {
    startTimeMs,
    startProgress,
    samples: traj.samples,
    offsets: traj.offsets,
    durationMs: traj.durationMs,
    clipPaths: traj.clipPaths,
  };
}

function runMorphClipAnimation(
  el: HTMLElement,
  entry: MorphEntry,
  nextTarget: number,
  cornerRatio: number,
  existing: MorphEntry | undefined,
  matchedShared: SharedMorphTimeline | null
): void {
  entry.morphToken += 1;
  const morphToken = entry.morphToken;
  entry.morphAnim?.cancel();
  entry.morphAnim = null;

  const nowMs = performance.now();
  const plan = resolveMorphTrajectory(
    existing,
    nextTarget,
    cornerRatio,
    matchedShared,
    nowMs
  );
  const elapsedMs = Math.max(0, nowMs - plan.startTimeMs);

  entry.targetProgress = nextTarget;
  entry.morphStartProgress = plan.startProgress;
  entry.morphStartTimeMs = plan.startTimeMs;
  entry.samples = plan.samples;
  entry.durationMs = plan.durationMs;

  if (
    plan.durationMs > 0 &&
    plan.clipPaths.length >= 2 &&
    elapsedMs < plan.durationMs
  ) {
    const frames: Keyframe[] = plan.clipPaths.map((clipPath, idx) => ({
      clipPath,
      offset: plan.offsets[idx],
    }));
    entry.morphAnim = runWaapi(el, frames, plan.durationMs, {
      fill: "forwards",
      onFinished: () => {
        if (entry.morphToken !== morphToken) return;
        entry.morphAnim?.cancel();
        entry.morphAnim = null;
        if (nextTarget === 0 && entry.targetProgress === 0) {
          el.style.clipPath = "";
        } else if (nextTarget > 0) {
          el.style.clipPath = buildMorphPolygonString(nextTarget, {
            cornerRatio,
          });
        }
        syncMorphWillChange(el, entry);
      },
    });
    syncMorphWillChange(el, entry);
    if (entry.morphAnim && elapsedMs > 0) {
      entry.morphAnim.currentTime = Math.min(plan.durationMs, elapsedMs);
    }
    return;
  }

  el.style.clipPath =
    nextTarget > 0 ? buildMorphPolygonString(nextTarget, { cornerRatio }) : "";
  syncMorphWillChange(el, entry);
}

function applyShapeMorph(
  el: HTMLElement,
  state: string,
  cornerRatio: number,
  counterEl?: HTMLElement | null,
  shared?: SharedMorphTimeline | null
): void {
  const existing = morphEntries.get(el);
  const nextTarget = resolveMorphTargetProgress(state);
  const entry = ensureMorphEntry(el);

  if (prefersReducedMotion()) {
    entry.morphToken += 1;
    entry.morphAnim?.cancel();
    entry.morphAnim = null;
    entry.targetProgress = nextTarget;
    entry.morphStartProgress = nextTarget;
    entry.morphStartTimeMs = 0;
    entry.samples = [];
    entry.durationMs = 0;
    syncMorphSpin(el, entry, false, counterEl);
    el.style.clipPath =
      nextTarget > 0
        ? buildMorphPolygonString(nextTarget, { cornerRatio })
        : "";
    el.style.willChange = "";
    return;
  }

  const matchedShared =
    shared &&
    shared.state === state &&
    Math.abs(shared.targetProgress - nextTarget) <= 0.002
      ? shared
      : null;
  const needsSharedJoin =
    matchedShared !== null &&
    Math.abs(entry.morphStartTimeMs - matchedShared.startTimeMs) > 0.5;
  const shouldMorph =
    !existing ||
    needsSharedJoin ||
    Math.abs(nextTarget - entry.targetProgress) > 0.002 ||
    (nextTarget > 0 && !el.style.clipPath && !entry.morphAnim);

  if (shouldMorph) {
    runMorphClipAnimation(
      el,
      entry,
      nextTarget,
      cornerRatio,
      existing,
      matchedShared
    );
  }

  const sharedSpin =
    matchedShared && matchedShared.spinStartTimeMs !== null
      ? {
          startTimeMs: matchedShared.spinStartTimeMs,
          startDeg: matchedShared.spinStartDeg,
        }
      : null;
  syncMorphSpin(el, entry, state === "playing", counterEl, sharedSpin);
}

function syncMusicButtonMorph(
  btn: HTMLElement,
  shared?: SharedMorphTimeline | null
): void {
  const orbShape = btn.querySelector<HTMLElement>(".music-orb-shape");
  if (!orbShape) return;
  const state = btn.dataset.musicState ?? "idle";
  const matchedShared = shared && shared.state === state ? shared : null;
  applyShapeMorph(orbShape, state, 1 / 3, null, matchedShared);
}

function syncMusicPlayerMorph(
  player: HTMLElement,
  shared?: SharedMorphTimeline | null
): void {
  const syncToken = ++playerMorphSyncToken;
  const playBtn = player.querySelector<
    HTMLElement & { updateComplete?: Promise<boolean> }
  >("#music-play");
  if (!playBtn) return;

  const applyLiveState = (): boolean => {
    if (!playBtn.isConnected || !player.isConnected) return true;
    const { base, wrapper } = getPlayerPlayElements(player);
    if (!base) return false;
    const liveState = player.dataset.state ?? "idle";
    const matchedShared =
      shared && shared.state === liveState
        ? shared
        : sharedMorphTimeline && sharedMorphTimeline.state === liveState
          ? sharedMorphTimeline
          : null;
    // Always read the latest state from the player so earlier upgrades never apply stale state.
    applyShapeMorph(base, liveState, 0.2, wrapper, matchedShared);
    return true;
  };

  if (applyLiveState()) return;

  const waitForShadowBase = (attemptsLeft: number): void => {
    if (syncToken !== playerMorphSyncToken || !playBtn.isConnected) return;
    if (applyLiveState() || attemptsLeft <= 0) return;
    requestAnimationFrame(() => waitForShadowBase(attemptsLeft - 1));
  };

  void customElements.whenDefined("m3e-icon-button").then(async () => {
    if (!playBtn.isConnected) return;
    try {
      await playBtn.updateComplete;
    } catch {
      // Ignore upgrade rejection if element disconnected mid-navigation.
    }
    waitForShadowBase(16);
  });
}

function syncAllMusicMorphs(): void {
  const player = document.getElementById("music-player");
  const buttons = Array.from(
    document.querySelectorAll<HTMLElement>(".music-button[data-music-state]")
  );
  const playerState = player?.dataset.state ?? "idle";
  const nowMs = performance.now();

  const refEls: HTMLElement[] = [];
  const { base } = getPlayerPlayElements(player);
  if (base) refEls.push(base);
  for (const btn of buttons) {
    if ((btn.dataset.musicState ?? "idle") === playerState) {
      const orb = btn.querySelector<HTMLElement>(".music-orb-shape");
      if (orb) refEls.push(orb);
    }
  }

  const timeline =
    player || buttons.length > 0
      ? ensureSharedMorphTimeline(playerState, refEls, nowMs)
      : null;

  for (const btn of buttons) {
    syncMusicButtonMorph(btn, timeline);
  }
  if (player) syncMusicPlayerMorph(player, timeline);
}

function handleMusicMorphMutations(records: MutationRecord[]): void {
  let playerChanged = false;
  const changedButtons = new Set<HTMLElement>();
  for (const record of records) {
    const target = record.target;
    if (!(target instanceof HTMLElement)) continue;
    if (record.attributeName === "data-music-state") {
      changedButtons.add(target);
    } else if (
      target.id === "music-player" &&
      (record.attributeName === "data-state" ||
        record.attributeName === "data-open")
    ) {
      playerChanged = true;
    }
  }

  if (!playerChanged && changedButtons.size === 0) return;

  const player = document.getElementById("music-player");
  const playerState = player?.dataset.state ?? "idle";
  const activeButtons = Array.from(changedButtons).filter(
    btn => (btn.dataset.musicState ?? "idle") === playerState
  );
  const timeline =
    playerChanged || activeButtons.length > 0
      ? ensureSharedMorphTimeline(
          playerState,
          collectMorphRefElements(player, activeButtons),
          performance.now()
        )
      : sharedMorphTimeline;

  if (playerChanged && player) {
    syncMusicPlayerMorph(player, timeline);
    syncMatchingMusicButtons(playerState, timeline);
  }
  for (const btn of changedButtons) {
    syncMusicButtonMorph(btn, timeline);
  }
}

function collectMorphRefElements(
  player: HTMLElement | null,
  buttons: HTMLElement[]
): HTMLElement[] {
  const refEls: HTMLElement[] = [];
  const { base } = getPlayerPlayElements(player);
  if (base) refEls.push(base);
  for (const btn of buttons) {
    const orb = btn.querySelector<HTMLElement>(".music-orb-shape");
    if (orb) refEls.push(orb);
  }
  return refEls;
}

function syncMatchingMusicButtons(
  playerState: string,
  timeline: SharedMorphTimeline | null
): void {
  for (const btn of document.querySelectorAll<HTMLElement>(
    ".music-button[data-music-state]"
  )) {
    if ((btn.dataset.musicState ?? "idle") === playerState) {
      syncMusicButtonMorph(btn, timeline);
    }
  }
}

function initMusicMorphObserver(): void {
  syncAllMusicMorphs();

  if (!document.body) return;
  if (morphObserver && observedMorphBody === document.body) return;

  morphObserver?.disconnect();
  observedMorphBody = document.body;
  morphObserver = new MutationObserver(handleMusicMorphMutations);
  morphObserver.observe(document.body, {
    attributes: true,
    subtree: true,
    attributeFilter: ["data-music-state", "data-state", "data-open"],
  });
  invariant(
    observedMorphBody === document.body,
    "Music morph observer must stay attached to active document.body"
  );
}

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

function initScrollReveals(isSwap: boolean): void {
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

  const foldY = window.innerHeight * 0.96;
  const measurements = targets
    .filter(el => el.dataset.reveal !== "in" && el.dataset.reveal !== "settled")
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

// ---- Global Bottom-of-Site Background Pulse & Scroll Rubber-Banding ----
const bottomPulseDetector = createBottomArrivalDetector();
const scrollVelocityTracker = createScrollVelocityTracker();
const manualScrollGate = createManualScrollGate();
let bottomPulseAnim: WaapiGroup | null = null;
let bottomPulseToken = 0;
const activeImpactRipples = new Map<HTMLElement, Animation>();
let impactRippleToken = 0;
let scrollMetricsFrame = 0;
let cleanupScrollMetrics: (() => void) | undefined;
let cleanupManualScrollIntents: (() => void) | undefined;

let lastRubberScrollTop = 0;
let lastRubberTimeMs = 0;
let signedRubberVelocity = 0;
let rubberSettleTimer = 0;
let rubberTargets: HTMLElement[] = [];
const activeRubberElements = new Set<HTMLElement>();
const activeRubberEntries = new WeakMap<HTMLElement, WaapiEntry>();

const IMPACT_RIPPLE_SELECTOR = [
  "footer",
  "section[data-footnotes] > ol > li",
  "li.stagger-item:has(> m3e-card.post-card)",
  "main article > :is(p, pre, blockquote, .callout, details, figure, ul, ol)",
  "main .prose > :is(p, pre, blockquote, .callout, details, figure, ul, ol)",
].join(", ");

function clearImpactRipples(): void {
  impactRippleToken += 1;
  for (const [el, anim] of activeImpactRipples) {
    anim.cancel();
    el.style.transform = "";
    el.style.transformOrigin = "";
    el.style.willChange = "";
  }
  activeImpactRipples.clear();
}

function collectImpactRippleTargets(vh: number): Array<{
  el: HTMLElement;
  distFromBottom: number;
  isFooter: boolean;
}> {
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>(IMPACT_RIPPLE_SELECTOR)
  );
  // Batch all layout reads strictly before starting any animations.
  const measured: Array<{
    el: HTMLElement;
    distFromBottom: number;
    isFooter: boolean;
  }> = [];

  for (const el of candidates) {
    if (!el.isConnected) continue;
    const isFooter = el.tagName === "FOOTER";
    if (!isFooter) {
      const hasCssAnim = el
        .getAnimations()
        .some(a => a instanceof CSSAnimation && a.playState === "running");
      if (hasCssAnim) continue;
    }
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    if (r.bottom <= 40 || r.top >= vh + 24) continue;
    measured.push({
      el,
      distFromBottom: Math.max(0, vh - r.bottom),
      isFooter,
    });
  }

  measured.sort((a, b) => a.distFromBottom - b.distFromBottom);
  return measured.slice(0, 6);
}

function triggerImpactRipple(intensity: number): void {
  if (prefersReducedMotion()) return;
  const vh = window.innerHeight || 800;
  clearImpactRipples();
  const token = impactRippleToken;
  const targets = collectImpactRippleTargets(vh);

  for (const { el, distFromBottom, isFooter } of targets) {
    const heightFactor = Math.max(0.28, 1 - distFromBottom / (vh * 1.05));
    const local = intensity * heightFactor;
    const baseLift = isFooter ? 7.5 : 5.2;
    const liftPx = -baseLift * local;
    const squashY = 1 - (isFooter ? 0.015 : 0.009) * local;
    const squashX = 1 + (isFooter ? 0.004 : 0.0025) * local;
    const delayMs = isFooter
      ? 0
      : Math.min(165, Math.round(distFromBottom * 0.22));

    const traj = bakeSpringTrajectory(
      { y: liftPx, sx: squashX, sy: squashY },
      { y: 0, sx: 1, sy: 1 },
      SPRING_PRESETS.spatialFast
    );
    if (traj.durationMs === 0) continue;

    const frames: Keyframe[] = [
      {
        transform: "translate3d(0, 0, 0) scale3d(1, 1, 1)",
        offset: 0,
      },
      ...traj.samples.map((s, idx) => ({
        transform: `translate3d(0, ${s.y.toFixed(2)}px, 0) scale3d(${s.sx.toFixed(4)}, ${s.sy.toFixed(4)}, 1)`,
        offset: Math.min(1, 0.08 + traj.offsets[idx] * 0.92),
      })),
    ];

    el.style.transformOrigin = "center bottom";
    el.style.willChange = "transform";
    const anim = runWaapi(el, frames, traj.durationMs + 42, {
      fill: "none",
      delay: delayMs,
      onFinished: () => {
        if (impactRippleToken !== token) return;
        if (activeImpactRipples.get(el) === anim) {
          activeImpactRipples.delete(el);
        }
        el.style.transform = "";
        el.style.transformOrigin = "";
        el.style.willChange = "";
      },
    });
    if (anim) activeImpactRipples.set(el, anim);
  }
}

function clearBottomPulse(): void {
  bottomPulseToken += 1;
  bottomPulseAnim?.cancel();
  bottomPulseAnim = null;
  clearImpactRipples();
  const el = document.getElementById("bottom-pulse");
  if (el) el.style.willChange = "";
}

function triggerBottomPulse(intensity = 1): void {
  if (prefersReducedMotion()) return;
  const el = document.getElementById("bottom-pulse");
  if (!el) return;

  triggerHapticTick();
  const live = bottomPulseAnim ? readLiveVisualState(el) : null;
  bottomPulseToken += 1;
  const token = bottomPulseToken;
  bottomPulseAnim?.cancel();
  bottomPulseAnim = null;

  const peakAura = Math.min(0.92, Math.max(0.55, intensity * 0.88));
  const startAura = live ? Math.max(live.o, peakAura * 0.4) : 0;

  const auraRise = bakeSpringTrajectory(
    { o: startAura },
    { o: peakAura },
    SPRING_PRESETS.effectsFast
  );
  const auraFade = bakeSpringTrajectory(
    { o: peakAura },
    { o: 0 },
    SPRING_PRESETS.effectsDefault
  );
  const holdMs = 55;
  const auraDuration = auraRise.durationMs + holdMs + auraFade.durationMs;
  const auraFrames: Keyframe[] = [
    ...auraRise.samples.map((s, idx) => ({
      opacity: clampOpacity(s.o),
      offset: (auraRise.offsets[idx] * auraRise.durationMs) / auraDuration,
    })),
    {
      opacity: clampOpacity(peakAura),
      offset: (auraRise.durationMs + holdMs) / auraDuration,
    },
    ...auraFade.samples.slice(1).map((s, idx) => ({
      opacity: clampOpacity(s.o),
      offset:
        (auraRise.durationMs +
          holdMs +
          auraFade.offsets[idx + 1] * auraFade.durationMs) /
        auraDuration,
    })),
  ];

  // Primary expanding shockwave ring from bottom center.
  const primaryPeak = Math.min(0.95, Math.max(0.68, intensity * 0.94));
  const primaryFrames: Keyframe[] = [
    {
      transform: "translate3d(0, 0, 0) scale3d(0.28, 0.2, 1)",
      opacity: 0,
      offset: 0,
    },
    {
      transform: "translate3d(0, -14px, 0) scale3d(0.58, 0.44, 1)",
      opacity: Number(primaryPeak.toFixed(3)),
      offset: 0.14,
    },
    {
      transform: "translate3d(0, -34px, 0) scale3d(1.12, 0.96, 1)",
      opacity: Number((primaryPeak * 0.62).toFixed(3)),
      offset: 0.5,
    },
    {
      transform: "translate3d(0, -56px, 0) scale3d(1.68, 1.5, 1)",
      opacity: 0,
      offset: 1,
    },
  ];

  // Trailing secondary ripple for physical follow-through.
  const secondaryPeak = Math.min(0.76, Math.max(0.48, intensity * 0.72));
  const secondaryFrames: Keyframe[] = [
    {
      transform: "translate3d(0, 0, 0) scale3d(0.22, 0.16, 1)",
      opacity: 0,
      offset: 0,
    },
    {
      transform: "translate3d(0, -10px, 0) scale3d(0.48, 0.36, 1)",
      opacity: Number(secondaryPeak.toFixed(3)),
      offset: 0.16,
    },
    {
      transform: "translate3d(0, -26px, 0) scale3d(0.94, 0.82, 1)",
      opacity: Number((secondaryPeak * 0.5).toFixed(3)),
      offset: 0.52,
    },
    {
      transform: "translate3d(0, -42px, 0) scale3d(1.36, 1.24, 1)",
      opacity: 0,
      offset: 1,
    },
  ];

  el.style.willChange = "opacity";
  const anims: Animation[] = [];
  const auraAnim = runWaapi(el, auraFrames, auraDuration, { fill: "none" });
  if (auraAnim) anims.push(auraAnim);

  const primaryRing = runWaapi(el, primaryFrames, 720, {
    fill: "none",
    easing: "cubic-bezier(0.16, 1, 0.3, 1)",
    pseudoElement: "::before",
  });
  if (primaryRing) anims.push(primaryRing);

  const secondaryRing = runWaapi(el, secondaryFrames, 680, {
    fill: "none",
    delay: 95,
    easing: "cubic-bezier(0.16, 1, 0.3, 1)",
    pseudoElement: "::after",
  });
  if (secondaryRing) anims.push(secondaryRing);

  triggerImpactRipple(intensity);

  const cleanup = () => {
    if (bottomPulseToken !== token) return;
    bottomPulseAnim = null;
    el.style.willChange = "";
  };
  bottomPulseAnim = buildWaapiGroup(anims, cleanup, cleanup);
}

function isRubberTargetSettled(el: HTMLElement): boolean {
  const host = el.matches(".stagger-item")
    ? el
    : el.closest<HTMLElement>(".toc-side > nav");
  if (!host) return false;
  if (
    host.matches(".toc-side > nav") &&
    host.dataset.reveal !== "in" &&
    host.dataset.reveal !== "settled"
  ) {
    return false;
  }
  const hasRunningCss = host
    .getAnimations()
    .some(a => a instanceof CSSAnimation && a.playState === "running");
  if (hasRunningCss) return false;
  if (el.matches(".stagger-item") && el.style.animation !== "none") {
    el.style.animation = "none";
  }
  return true;
}

function settleScrollRubberBand(): void {
  if (rubberSettleTimer) {
    window.clearTimeout(rubberSettleTimer);
    rubberSettleTimer = 0;
  }
  if (activeRubberElements.size === 0) return;

  for (const el of activeRubberElements) {
    const existing = activeRubberEntries.get(el);
    const liveSy = existing?.anim
      ? readLiveVisualState(el).sy
      : parseMatrixTransform(el.style.transform).sy;
    const entry: WaapiEntry = existing ?? { anim: null, token: 0 };
    entry.token += 1;
    const token = entry.token;
    entry.anim?.cancel();
    entry.anim = null;
    activeRubberEntries.set(el, entry);
    el.style.transform = "";

    const traj = bakeSpringTrajectory(
      { sy: liveSy },
      { sy: 1 },
      SPRING_PRESETS.spatialFast
    );
    if (traj.durationMs === 0) {
      el.style.transformOrigin = "";
      el.style.willChange = "";
      continue;
    }

    const frames: Keyframe[] = traj.samples.map((s, idx) => ({
      transform: `translate3d(0, 0, 0) scale3d(1, ${s.sy.toFixed(4)}, 1)`,
      offset: traj.offsets[idx],
    }));
    entry.anim = runWaapi(el, frames, traj.durationMs, {
      fill: "forwards",
      onFinished: () => {
        if (entry.token !== token) return;
        entry.anim?.cancel();
        entry.anim = null;
        el.style.transform = "";
        el.style.transformOrigin = "";
        el.style.willChange = "";
      },
    });
  }
  activeRubberElements.clear();
}

function clearScrollRubberBand(): void {
  if (rubberSettleTimer) {
    window.clearTimeout(rubberSettleTimer);
    rubberSettleTimer = 0;
  }
  for (const el of rubberTargets) {
    const entry = activeRubberEntries.get(el);
    if (entry) {
      entry.token += 1;
      entry.anim?.cancel();
      entry.anim = null;
    }
    el.style.transform = "";
    el.style.transformOrigin = "";
    el.style.willChange = "";
  }
  activeRubberElements.clear();
  signedRubberVelocity = 0;
}

function applyScrollRubberBand(velocityPxPerMs: number): void {
  if (prefersReducedMotion() || rubberTargets.length === 0) return;
  const { sy, origin } = computeScrollRubberBand(velocityPxPerMs);
  if (Math.abs(sy - 1) <= 0.0005) {
    settleScrollRubberBand();
    return;
  }

  const vh = window.innerHeight || 800;
  // Batch bounding-rect reads strictly before writing transform updates.
  const visible = rubberTargets
    .filter(el => el.isConnected && isRubberTargetSettled(el))
    .filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.bottom > -80 && r.top < vh + 80;
    });

  for (const el of visible) {
    const entry = activeRubberEntries.get(el);
    if (entry?.anim) {
      entry.token += 1;
      entry.anim.cancel();
      entry.anim = null;
    }
    el.style.willChange = "transform";
    el.style.transformOrigin = origin;
    el.style.transform = `translate3d(0, 0, 0) scale3d(1, ${sy.toFixed(4)}, 1)`;
    activeRubberElements.add(el);
  }

  if (rubberSettleTimer) window.clearTimeout(rubberSettleTimer);
  rubberSettleTimer = window.setTimeout(settleScrollRubberBand, 85);
}

const MANUAL_SCROLL_KEYS = new Set(["ArrowDown", "PageDown", "End", " "]);
const PROGRAMMATIC_JUMP_SELECTOR =
  'a[href^="#"], a[data-footnote-ref], a[data-footnote-backref], .toc-side a, .toc-popover a, [data-back-to-top], #skip-to-content';

function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    Boolean(target.closest("input, textarea, select, [contenteditable]"))
  );
}

function bindManualScrollIntents(): () => void {
  const markManual = () => {
    manualScrollGate.recordManualIntent(performance.now());
  };

  const suppressJump = () => {
    manualScrollGate.suppress(
      performance.now(),
      DEFAULT_PROGRAMMATIC_SUPPRESS_MS
    );
    scrollVelocityTracker.reset();
    signedRubberVelocity = 0;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      isEditableTarget(e.target) ||
      !MANUAL_SCROLL_KEYS.has(e.key)
    ) {
      return;
    }
    markManual();
  };

  const onPointerDown = (e: PointerEvent) => {
    const viewportWidth = document.documentElement.clientWidth;
    if (viewportWidth > 0 && e.clientX >= viewportWidth - 20) {
      markManual();
    }
  };

  const onCaptureClick = (e: Event) => {
    if (
      e.target instanceof Element &&
      e.target.closest(PROGRAMMATIC_JUMP_SELECTOR)
    ) {
      suppressJump();
    }
  };

  window.addEventListener("wheel", markManual, { passive: true });
  window.addEventListener("touchstart", markManual, { passive: true });
  window.addEventListener("touchmove", markManual, { passive: true });
  window.addEventListener("keydown", onKeyDown, { passive: true });
  window.addEventListener("pointerdown", onPointerDown, { passive: true });
  window.addEventListener("hashchange", suppressJump, { passive: true });
  document.addEventListener("click", onCaptureClick, { capture: true });

  return () => {
    window.removeEventListener("wheel", markManual);
    window.removeEventListener("touchstart", markManual);
    window.removeEventListener("touchmove", markManual);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("hashchange", suppressJump);
    document.removeEventListener("click", onCaptureClick, { capture: true });
  };
}

function checkScrollMetrics(): void {
  const progress = readScrollProgress();
  const now = performance.now();
  const allowManual = manualScrollGate.isManualAllowed(now);
  const result = bottomPulseDetector.update(progress, {
    primeOnly: !allowManual,
    velocityPxPerMs: allowManual ? scrollVelocityTracker.getPeak(now) : 0,
  });
  invariant(
    !(result.triggered && !allowManual),
    "Bottom pulse must never trigger without recent manual scroll intent"
  );
  if (result.triggered) {
    triggerBottomPulse(result.intensity);
  }
  applyScrollRubberBand(signedRubberVelocity);
}

function onScrollMetricEvent(e: Event): void {
  const now = performance.now();
  const top = readCurrentScrollTop();
  scrollVelocityTracker.record(top, now);

  if (e.type === "scrollend") {
    signedRubberVelocity = 0;
    settleScrollRubberBand();
    return;
  }

  const dt = now - lastRubberTimeMs;
  if (lastRubberTimeMs > 0 && dt > 0 && dt <= 120) {
    const raw = (top - lastRubberScrollTop) / dt;
    signedRubberVelocity = signedRubberVelocity * 0.45 + raw * 0.55;
  } else {
    signedRubberVelocity = 0;
  }
  lastRubberScrollTop = top;
  lastRubberTimeMs = now;

  if (!scrollMetricsFrame) {
    scrollMetricsFrame = requestAnimationFrame(() => {
      scrollMetricsFrame = 0;
      checkScrollMetrics();
    });
  }
}

function initScrollEffects(): void {
  cleanupScrollMetrics?.();
  cleanupManualScrollIntents?.();
  if (scrollMetricsFrame) {
    cancelAnimationFrame(scrollMetricsFrame);
    scrollMetricsFrame = 0;
  }
  clearBottomPulse();
  clearScrollRubberBand();
  bottomPulseDetector.reset();
  scrollVelocityTracker.reset();
  manualScrollGate.reset();

  rubberTargets = Array.from(
    document.querySelectorAll<HTMLElement>(
      "li.stagger-item:has(> m3e-card.post-card), .toc-side nav li"
    )
  );
  const top = readCurrentScrollTop();
  lastRubberScrollTop = top;
  lastRubberTimeMs = performance.now();
  scrollVelocityTracker.record(top, lastRubberTimeMs);
  bottomPulseDetector.update(readScrollProgress(), {
    primeOnly: true,
    velocityPxPerMs: 0,
  });
  cleanupManualScrollIntents = bindManualScrollIntents();
  cleanupScrollMetrics = subscribeScrollMetrics(onScrollMetricEvent);
}

// ---- Subtle Magnetic Cursor Pull for BackToTopButton (#post-fab) ----
const finePointerMedia = window.matchMedia(
  "(hover: hover) and (pointer: fine)"
);
let magnetAnim: Animation | null = null;
let magnetToken = 0;
let magnetLastX = 0;
let magnetLastY = 0;
let cleanupMagnet: (() => void) | undefined;

function clearMagnet(el: HTMLElement): void {
  magnetToken += 1;
  magnetAnim?.cancel();
  magnetAnim = null;
  magnetLastX = 0;
  magnetLastY = 0;
  el.style.transform = "";
  el.style.willChange = "";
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

let headerFlipRaf = 0;

function scheduleHeaderFlipSync(): void {
  if (headerFlipRaf) cancelAnimationFrame(headerFlipRaf);
  headerFlipRaf = requestAnimationFrame(() => {
    headerFlipRaf = 0;
    syncHeaderFlipNav();
  });
}

document.addEventListener("astro:before-swap", () => {
  if (headerFlipRaf) {
    cancelAnimationFrame(headerFlipRaf);
    headerFlipRaf = 0;
  }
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
  releasePress(true);
  cleanupScrollMetrics?.();
  cleanupScrollMetrics = undefined;
  cleanupManualScrollIntents?.();
  cleanupManualScrollIntents = undefined;
  clearBottomPulse();
  clearScrollRubberBand();
  cleanupMagnet?.();
  cleanupMagnet = undefined;
});

// Run inside ViewTransition callback so new-page snapshots already have final reveal states.
document.addEventListener("astro:after-swap", () => {
  initScrollReveals(true);
});

document.addEventListener("astro:page-load", () => {
  const isNavigated = document.documentElement.hasAttribute("data-navigated");
  initScrollReveals(isNavigated);
  initScrollEffects();
  initMagneticFab();
  initMusicMorphObserver();
  scheduleHeaderFlipSync();
});

window.addEventListener("resize", () => {
  if (desktopNavMedia.matches) {
    syncHeaderFlipNav();
  }
});
desktopNavMedia.addEventListener("change", syncHeaderFlipNav);
initScrollReveals(false);
initScrollEffects();
initMagneticFab();
initMusicMorphObserver();
scheduleHeaderFlipSync();
