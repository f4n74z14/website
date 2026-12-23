import { prefersReducedMotion } from "@/utils/client";
import {
  SPRING_PRESETS,
  computeFlipDelta,
  isSpringSettled,
  rubberBand,
  shouldDismissGesture,
  stepSpring,
  type RectLike,
  type SpringConfig,
  type SpringState,
} from "@/utils/motion";

export type SpringDriver<K extends string> = {
  setTarget: (targets: Record<K, number>) => void;
  snap: (values: Record<K, number>) => void;
  stop: () => void;
};

export function createSpringDriver<K extends string>(
  initial: Record<K, number>,
  onUpdate: (values: Record<K, number>) => void,
  config: SpringConfig = SPRING_PRESETS.spatialFast,
  onSettled?: () => void
): SpringDriver<K> {
  const keys = Object.keys(initial) as K[];
  const states = {} as Record<K, SpringState>;
  const targets = {} as Record<K, number>;
  const snapshot = {} as Record<K, number>;
  let rafId = 0;
  let lastTime = 0;

  for (const key of keys) {
    states[key] = { position: initial[key], velocity: 0 };
    targets[key] = initial[key];
    snapshot[key] = initial[key];
  }

  const stop = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastTime = 0;
  };

  const snap = (values: Record<K, number>) => {
    stop();
    for (const key of keys) {
      states[key] = { position: values[key], velocity: 0 };
      targets[key] = values[key];
      snapshot[key] = values[key];
    }
    onUpdate(snapshot);
    onSettled?.();
  };

  const tick = (now: number) => {
    const dt = lastTime > 0 ? (now - lastTime) / 1000 : 1 / 60;
    lastTime = now;
    let settled = true;

    for (const key of keys) {
      const next = stepSpring(states[key], targets[key], config, dt);
      if (isSpringSettled(next, targets[key])) {
        states[key] = { position: targets[key], velocity: 0 };
      } else {
        states[key] = next;
        settled = false;
      }
      snapshot[key] = states[key].position;
    }

    onUpdate(snapshot);
    if (settled) {
      rafId = 0;
      lastTime = 0;
      onSettled?.();
      return;
    }
    rafId = requestAnimationFrame(tick);
  };

  const setTarget = (nextTargets: Record<K, number>) => {
    if (prefersReducedMotion()) {
      snap(nextTargets);
      return;
    }
    for (const key of keys) {
      targets[key] = nextTargets[key];
    }
    if (!rafId) {
      lastTime = 0;
      rafId = requestAnimationFrame(tick);
    }
  };

  return { setTarget, snap, stop };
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
  const driver = createSpringDriver(
    { x: startX, y: startY, sx: startSx, sy: startSy },
    v => {
      el.style.transform = `translate3d(${v.x.toFixed(2)}px, ${v.y.toFixed(2)}px, 0) scale(${v.sx.toFixed(4)}, ${v.sy.toFixed(4)})`;
    },
    config,
    () => {
      el.style.transform = "";
      el.style.willChange = "";
    }
  );
  driver.setTarget({ x: 0, y: 0, sx: 1, sy: 1 });
  return () => {
    driver.stop();
    el.style.transform = "";
    el.style.willChange = "";
  };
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
  let lastY = 0;
  let lastTime = 0;
  let velocity = 0;
  let dragging = false;
  let currentOffset = 0;

  const snapDriver = createSpringDriver(
    { y: 0 },
    v => {
      currentOffset = v.y;
      surface.style.transform = `translate3d(0, ${v.y.toFixed(2)}px, 0)`;
    },
    SPRING_PRESETS.sheet,
    () => {
      if (Math.abs(currentOffset) < 0.2) {
        surface.style.transform = "";
        surface.style.willChange = "";
      }
    }
  );

  const resetPointer = () => {
    pointerId = null;
    dragging = false;
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || prefersReducedMotion()) return;
    if (
      e.target instanceof Element &&
      (e.target.closest(ignoreSelector) || (canStart && !canStart(e.target)))
    ) {
      return;
    }
    snapDriver.stop();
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
    const rawDy = e.clientY - startY;
    const rawDx = e.clientX - startX;

    if (!dragging) {
      if (Math.abs(rawDy) < 8 || Math.abs(rawDx) > Math.abs(rawDy)) return;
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

    const visualY =
      rawDy < 0
        ? rubberBand(rawDy, Math.max(80, surface.offsetHeight), 0.32)
        : rawDy;
    currentOffset = visualY;
    surface.style.transform = `translate3d(0, ${visualY.toFixed(2)}px, 0)`;
  };

  const finishDrag = (e: PointerEvent, cancelled: boolean) => {
    if (e.pointerId !== pointerId) return;
    const wasDragging = dragging;
    const finalOffset = currentOffset;
    const finalVelocity = velocity;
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
      }
      currentOffset = 0;
      onDismiss();
      return;
    }

    snapDriver.snap({ y: finalOffset });
    snapDriver.setTarget({ y: 0 });
  };

  const onPointerUp = (e: PointerEvent) => finishDrag(e, false);
  const onPointerCancel = (e: PointerEvent) => finishDrag(e, true);

  surface.addEventListener("pointerdown", onPointerDown);
  surface.addEventListener("pointermove", onPointerMove);
  surface.addEventListener("pointerup", onPointerUp);
  surface.addEventListener("pointercancel", onPointerCancel);

  return () => {
    snapDriver.stop();
    surface.removeEventListener("pointerdown", onPointerDown);
    surface.removeEventListener("pointermove", onPointerMove);
    surface.removeEventListener("pointerup", onPointerUp);
    surface.removeEventListener("pointercancel", onPointerCancel);
    surface.style.transform = "";
    surface.style.willChange = "";
  };
}

// ---- Desktop Header FLIP Active Nav Indicator ----
const desktopNavMedia = window.matchMedia("(min-width: 768px)");
let prevNavRect: { x: number; y: number; w: number; h: number } | null = null;
let navDriver: SpringDriver<"x" | "y" | "w" | "h" | "o"> | null = null;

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
  if (candidates.length === 0) return null;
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
    delete menu.dataset.flipActive;
    menu.querySelector(".nav-flip-indicator")?.remove();
    navDriver?.stop();
    navDriver = null;
    return;
  }

  const active = getActiveDesktopNavItem(menu);
  let pill = menu.querySelector<HTMLElement>(".nav-flip-indicator");
  if (!active) {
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

  const nextRect = measureNavItem(menu, active);
  if (nextRect.w === 0 || nextRect.h === 0) return;

  menu.dataset.flipActive = "true";
  const indicator = pill;

  const apply = (v: {
    x: number;
    y: number;
    w: number;
    h: number;
    o: number;
  }) => {
    indicator.style.transform = `translate3d(${v.x.toFixed(2)}px, ${v.y.toFixed(2)}px, 0)`;
    indicator.style.width = `${Math.max(0, v.w).toFixed(2)}px`;
    indicator.style.height = `${Math.max(0, v.h).toFixed(2)}px`;
    indicator.style.opacity = `${Math.max(0, Math.min(1, v.o)).toFixed(3)}`;
  };

  navDriver?.stop();
  if (prevNavRect && !prefersReducedMotion()) {
    navDriver = createSpringDriver(
      {
        x: prevNavRect.x,
        y: prevNavRect.y,
        w: prevNavRect.w,
        h: prevNavRect.h,
        o: 1,
      },
      apply,
      SPRING_PRESETS.spatialFast
    );
    navDriver.setTarget({ ...nextRect, o: 1 });
  } else {
    navDriver = createSpringDriver(
      { ...nextRect, o: 1 },
      apply,
      SPRING_PRESETS.spatialFast
    );
    navDriver.snap({ ...nextRect, o: 1 });
  }
  prevNavRect = nextRect;
}

// ---- Tactile rAF Spring Press for Buttons, Cards & Interactive Surfaces ----
const PRESS_SELECTOR = [
  "m3e-button",
  "m3e-icon-button",
  "m3e-card.music-button",
  "m3e-card.m3-card-host",
  "#post-fab",
  "details:not(.callout) > summary",
  '.callout[data-collapsible="true"] > .callout-title',
  ".m3-flow-step",
  ".m3-flow-cycle",
  ".m3-dialog-bubble",
  "a[data-footnote-ref]",
  ".music-link",
  ".toc-side nav a",
  ".toc-popover nav a",
  "abbr.custom-tooltip",
].join(", ");

const SUBTLE_PRESS_SELECTOR =
  "m3e-card.m3-card-host, details:not(.callout) > summary, .callout[data-collapsible='true'] > .callout-title, .m3-flow-step, .m3-flow-cycle, .m3-dialog-bubble, .toc-side nav a, .toc-popover nav a";

const activePressDrivers = new WeakMap<HTMLElement, SpringDriver<"s">>();

function animatePress(el: HTMLElement, target: number): void {
  if (prefersReducedMotion()) return;
  let driver = activePressDrivers.get(el);
  if (!driver) {
    let current = 1;
    driver = createSpringDriver(
      { s: 1 },
      v => {
        current = v.s;
        el.style.scale = `${v.s.toFixed(4)}`;
      },
      SPRING_PRESETS.press,
      () => {
        if (Math.abs(current - 1) < 0.002) {
          el.style.scale = "";
        }
      }
    );
    activePressDrivers.set(el, driver);
  }
  driver.setTarget({ s: target });
}

function getPressTarget(node: EventTarget | null): HTMLElement | null {
  if (!(node instanceof Element)) return null;
  // Let nested links/controls receive their own press instead of squishing the outer container.
  const nestedInteractive = node.closest(
    "a, button, m3e-button, m3e-icon-button, m3e-card.music-button, abbr.custom-tooltip"
  );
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

const releasePress = () => {
  if (!pressedEl) return;
  const el = pressedEl;
  pressedEl = null;
  pressPointerId = null;
  delete el.dataset.pressed;
  animatePress(el, 1);
};

document.addEventListener("pointerup", releasePress);
document.addEventListener("pointercancel", releasePress);
document.addEventListener("pointerleave", e => {
  if (e.target === document.documentElement) releasePress();
});
window.addEventListener("scroll", releasePress, { passive: true });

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

function classifyRevealTarget(
  el: HTMLElement,
  foldY: number,
  isSwap: boolean
): boolean {
  if (el.dataset.reveal === "in" || el.dataset.reveal === "settled") {
    return false;
  }
  // Below-the-fold elements wait for scroll; on SPA swap, visible elements settle with the ViewTransition instead of flashing 1 -> 0 -> 1.
  if (el.getBoundingClientRect().top > foldY) {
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

  const foldY = window.innerHeight * 0.96;
  const pending = targets.filter(el => classifyRevealTarget(el, foldY, isSwap));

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

document.addEventListener("astro:before-swap", () => {
  const menu = document.getElementById("menu-items");
  const active =
    menu && desktopNavMedia.matches ? getActiveDesktopNavItem(menu) : null;
  prevNavRect = menu && active ? measureNavItem(menu, active) : null;
  navDriver?.stop();
  disconnectReveals();
  releasePress();
});

// Run inside the ViewTransition update callback so new-page snapshots already have final reveal states.
document.addEventListener("astro:after-swap", () => {
  initScrollReveals(true);
});

document.addEventListener("astro:page-load", () => {
  const isNavigated = document.documentElement.hasAttribute("data-navigated");
  initScrollReveals(isNavigated);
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
requestAnimationFrame(() => {
  syncHeaderFlipNav();
});
