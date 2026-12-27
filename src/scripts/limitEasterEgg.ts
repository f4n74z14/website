import { createSvgIcon, prefersReducedMotion } from "@/utils/client";
import { createStreakFsm } from "@/utils/streakFsm";

const LIMIT_CLICKS = 7;
const SPARKLE_START = 3;
const CLICK_WINDOW_MS = 950;
const POST_LIMIT_COOLDOWN_MS = 1200;
const SEQUENCE_MS = 3800;
const REDUCED_SEQUENCE_MS = 2000;
const SEQUENCE_FALLBACK_PAD_MS = 150;
const SPARKLE_CLEANUP_MS = 900;

const SPARKLE_PATH = [
  "M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2z",
];

const SPARKLE_COLORS = [
  "var(--nord-8)",
  "var(--nord-13)",
  "var(--nord-15)",
  "var(--nord-14)",
  "var(--nord-7)",
];

const streakFsm = createStreakFsm({
  sparkleStart: SPARKLE_START,
  limitClicks: LIMIT_CLICKS,
  clickWindowMs: CLICK_WINDOW_MS,
  cooldownMs: POST_LIMIT_COOLDOWN_MS,
});

let streakResetTimer = 0;
let cleanupTimer = 0;
let pendingNavTimer = 0;
let pendingBrandUrl: URL | null = null;
let activeOverlay: HTMLDivElement | null = null;
let activeSequenceGen: number | null = null;
let sequenceStartedAt = 0;
let preserveOverlayOnSwap = false;
const activeSparkles = new Set<HTMLSpanElement>();
const sparkleTimers = new Set<number>();

function clearPendingNav(): void {
  pendingBrandUrl = null;
  if (pendingNavTimer) {
    window.clearTimeout(pendingNavTimer);
    pendingNavTimer = 0;
  }
}

function clearSparkles(): void {
  for (const timer of sparkleTimers) {
    window.clearTimeout(timer);
  }
  sparkleTimers.clear();
  for (const star of activeSparkles) {
    star.remove();
  }
  activeSparkles.clear();
}

function clearTimers(): void {
  if (streakResetTimer) {
    window.clearTimeout(streakResetTimer);
    streakResetTimer = 0;
  }
  if (cleanupTimer) {
    window.clearTimeout(cleanupTimer);
    cleanupTimer = 0;
  }
}

function resetStreak(): void {
  streakFsm.resetStreak();
  if (streakResetTimer) {
    window.clearTimeout(streakResetTimer);
    streakResetTimer = 0;
  }
}

function parseBrandUrl(link: HTMLAnchorElement): URL | null {
  try {
    return new URL(link.href, window.location.href);
  } catch {
    return null;
  }
}

function isSameTarget(a: URL | null, b: URL): boolean {
  if (!a) return false;
  return a.origin === b.origin && a.pathname === b.pathname && !a.search;
}

function isSamePageLink(link: HTMLAnchorElement): boolean {
  const target = parseBrandUrl(link);
  if (!target) return false;
  return (
    target.origin === window.location.origin &&
    target.pathname === window.location.pathname &&
    !target.search
  );
}

function spawnSparkles(
  anchor: HTMLElement,
  count: number,
  spread: number
): void {
  if (prefersReducedMotion()) return;
  const target = anchor.isConnected
    ? anchor
    : document.querySelector<HTMLElement>("[data-site-brand]");
  if (!target) return;

  const rect = target.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const originX = rect.left + rect.width / 2;
  const originY = rect.top + rect.height / 2;

  for (let i = 0; i < count; i++) {
    const angle = ((Math.PI * 2) / count) * i + (Math.random() - 0.5) * 0.55;
    const distance = spread * (0.55 + Math.random() * 0.7);
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance;
    const size = Math.round(11 + Math.random() * 9);

    const star = document.createElement("span");
    star.className = "limit-sparkle";
    star.setAttribute("aria-hidden", "true");
    star.style.left = `${originX + (Math.random() - 0.5) * rect.width * 0.7}px`;
    star.style.top = `${originY + (Math.random() - 0.5) * rect.height * 0.4}px`;
    star.style.color =
      SPARKLE_COLORS[Math.floor(Math.random() * SPARKLE_COLORS.length)];
    star.style.setProperty("--dx", `${dx.toFixed(1)}px`);
    star.style.setProperty("--dy", `${dy.toFixed(1)}px`);
    star.style.setProperty(
      "--rot",
      `${Math.round((Math.random() - 0.5) * 140)}deg`
    );
    star.appendChild(createSvgIcon(SPARKLE_PATH, { size, strokeWidth: 1.5 }));
    document.body.appendChild(star);
    activeSparkles.add(star);

    let timer = 0;
    const cleanup = () => {
      if (timer) {
        window.clearTimeout(timer);
        sparkleTimers.delete(timer);
        timer = 0;
      }
      activeSparkles.delete(star);
      star.remove();
    };

    star.addEventListener("animationend", cleanup, { once: true });
    timer = window.setTimeout(cleanup, SPARKLE_CLEANUP_MS);
    sparkleTimers.add(timer);
  }
}

function clearOverlay(withCooldown: boolean, expectedGen?: number): void {
  if (expectedGen !== undefined && !streakFsm.isCurrent(expectedGen)) return;
  clearTimers();
  clearSparkles();
  clearPendingNav();
  preserveOverlayOnSwap = false;
  activeSequenceGen = null;

  const overlay = activeOverlay;
  activeOverlay = null;
  overlay?.remove();
  window.dispatchEvent(new CustomEvent("app:modal-state"));

  if (withCooldown) {
    streakFsm.finishSequence(performance.now(), expectedGen);
  } else {
    streakFsm.forceIdle();
  }
}

function triggerLimitSequence(
  brand: HTMLAnchorElement,
  sequenceGen: number
): void {
  clearTimers();
  activeOverlay?.remove();
  activeOverlay = null;
  activeSequenceGen = sequenceGen;
  sequenceStartedAt = performance.now();

  const reduced = prefersReducedMotion();
  const messageText = brand.dataset.limitMessage || "Вы достигли предела";

  spawnSparkles(brand, 14, 92);

  const overlay = document.createElement("div");
  overlay.className = reduced
    ? "limit-overlay limit-overlay-reduced"
    : "limit-overlay";

  const light = document.createElement("div");
  light.className = "limit-flashlight";
  light.setAttribute("aria-hidden", "true");

  const message = document.createElement("p");
  message.className = "limit-message";
  message.setAttribute("role", "status");
  message.setAttribute("aria-live", "polite");
  message.textContent = messageText;

  overlay.append(light, message);
  document.body.appendChild(overlay);
  activeOverlay = overlay;
  window.dispatchEvent(new CustomEvent("app:modal-state"));

  overlay.addEventListener(
    "animationend",
    event => {
      if (event.target === overlay) {
        clearOverlay(true, sequenceGen);
      }
    },
    { once: true }
  );

  cleanupTimer = window.setTimeout(
    () => clearOverlay(true, sequenceGen),
    (reduced ? REDUCED_SEQUENCE_MS : SEQUENCE_MS) + SEQUENCE_FALLBACK_PAD_MS
  );
}

function markPendingBrandNav(targetUrl: URL): void {
  pendingBrandUrl = targetUrl;
  if (pendingNavTimer) window.clearTimeout(pendingNavTimer);
  pendingNavTimer = window.setTimeout(() => {
    pendingBrandUrl = null;
    pendingNavTimer = 0;
  }, CLICK_WINDOW_MS);
}

function onBrandClick(e: MouseEvent): void {
  if (!(e.target instanceof Element)) return;
  const brand = e.target.closest<HTMLAnchorElement>("[data-site-brand]");
  if (!brand) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
    return;
  }

  const samePage = isSamePageLink(brand);
  const targetUrl = parseBrandUrl(brand);
  const isDuplicateInFlight =
    !samePage &&
    pendingBrandUrl !== null &&
    isSameTarget(targetUrl, pendingBrandUrl);

  const outcome = streakFsm.registerClick(performance.now());
  if (outcome.ignored) {
    // Only swallow clicks while the overlay is actively playing, or when already on this page.
    if (outcome.phase === "LOCKED" || samePage) {
      e.preventDefault();
    }
    return;
  }

  if (samePage || isDuplicateInFlight || outcome.triggeredLimit) {
    e.preventDefault();
  } else if (targetUrl) {
    // Let the very first cross-page click navigate immediately with zero delay.
    markPendingBrandNav(targetUrl);
  }

  if (streakResetTimer) window.clearTimeout(streakResetTimer);
  streakResetTimer = window.setTimeout(resetStreak, CLICK_WINDOW_MS);

  if (outcome.sparkleIntensity > 0) {
    spawnSparkles(
      brand,
      2 + outcome.sparkleIntensity * 2,
      34 + outcome.sparkleIntensity * 11
    );
  }

  if (outcome.triggeredLimit) {
    triggerLimitSequence(brand, outcome.generation);
  }
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.key === "Escape" && activeOverlay && activeSequenceGen !== null) {
    clearOverlay(true, activeSequenceGen);
  }
}

document.addEventListener("click", onBrandClick, { capture: true });
document.addEventListener("keydown", onKeyDown);

document.addEventListener("astro:before-swap", event => {
  clearSparkles();
  const swapEvent = event as Event & { to?: URL };
  const matchesBrandNav =
    pendingBrandUrl !== null &&
    isSameTarget(swapEvent.to ?? null, pendingBrandUrl);

  if (matchesBrandNav) {
    preserveOverlayOnSwap = activeOverlay !== null;
    return;
  }

  clearOverlay(false);
});

document.addEventListener("astro:after-swap", () => {
  clearPendingNav();
  if (preserveOverlayOnSwap && activeOverlay && !activeOverlay.isConnected) {
    const elapsedMs = Math.max(0, performance.now() - sequenceStartedAt);
    activeOverlay.style.animationDelay = `-${elapsedMs.toFixed(0)}ms`;
    const light = activeOverlay.querySelector<HTMLElement>(".limit-flashlight");
    if (light) {
      light.style.animationDelay = `-${elapsedMs.toFixed(0)}ms`;
    }
    document.body.appendChild(activeOverlay);
    window.dispatchEvent(new CustomEvent("app:modal-state"));
  }
  preserveOverlayOnSwap = false;
});
