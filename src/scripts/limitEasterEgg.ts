import { navigate } from "astro:transitions/client";
import { createSvgIcon, prefersReducedMotion } from "@/utils/client";
import { createStreakFsm } from "@/utils/streakFsm";

const LIMIT_CLICKS = 7;
const SPARKLE_START = 3;
const CLICK_WINDOW_MS = 950;
const REDIRECT_DEBOUNCE_MS = 350;
const POST_LIMIT_COOLDOWN_MS = 1200;
const SEQUENCE_MS = 3800;
const REDUCED_SEQUENCE_MS = 2000;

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
let redirectTimer = 0;
let streakResetTimer = 0;
let cleanupTimer = 0;
let activeOverlay: HTMLDivElement | null = null;

function clearTimers(): void {
  if (redirectTimer) {
    window.clearTimeout(redirectTimer);
    redirectTimer = 0;
  }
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

function spawnSparkles(
  anchor: HTMLElement,
  count: number,
  spread: number
): void {
  if (prefersReducedMotion()) return;
  const rect = anchor.getBoundingClientRect();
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

    star.addEventListener("animationend", () => star.remove(), { once: true });
    window.setTimeout(() => star.remove(), 900);
  }
}

function clearOverlay(withCooldown: boolean, expectedGen?: number): void {
  if (expectedGen !== undefined && !streakFsm.isCurrent(expectedGen)) return;
  clearTimers();
  activeOverlay?.remove();
  activeOverlay = null;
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

  cleanupTimer = window.setTimeout(
    () => clearOverlay(true, sequenceGen),
    reduced ? REDUCED_SEQUENCE_MS : SEQUENCE_MS
  );
}

function isSamePageLink(link: HTMLAnchorElement): boolean {
  try {
    const target = new URL(link.href, window.location.href);
    return (
      target.origin === window.location.origin &&
      target.pathname === window.location.pathname &&
      !target.search
    );
  } catch {
    return false;
  }
}

function scheduleRedirect(brand: HTMLAnchorElement): void {
  if (redirectTimer) window.clearTimeout(redirectTimer);
  if (isSamePageLink(brand) || streakFsm.isLocked()) return;

  const targetHref = brand.href;
  const scheduledGen = streakFsm.getGeneration();
  redirectTimer = window.setTimeout(() => {
    redirectTimer = 0;
    if (!streakFsm.isCurrent(scheduledGen) || streakFsm.isLocked()) return;
    resetStreak();
    void navigate(targetHref);
  }, REDIRECT_DEBOUNCE_MS);
}

function onBrandClick(e: MouseEvent): void {
  if (!(e.target instanceof Element)) return;
  const brand = e.target.closest<HTMLAnchorElement>("[data-site-brand]");
  if (!brand) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
    return;
  }

  // Always intercept in capture phase so ClientRouter waits on our debounce/sparkle lock.
  e.preventDefault();

  const outcome = streakFsm.registerClick(performance.now());
  if (outcome.ignored) {
    if (redirectTimer) {
      window.clearTimeout(redirectTimer);
      redirectTimer = 0;
    }
    return;
  }

  if (streakResetTimer) window.clearTimeout(streakResetTimer);
  streakResetTimer = window.setTimeout(resetStreak, CLICK_WINDOW_MS);

  if (outcome.shouldScheduleRedirect) {
    scheduleRedirect(brand);
  } else if (redirectTimer) {
    window.clearTimeout(redirectTimer);
    redirectTimer = 0;
  }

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

document.addEventListener("click", onBrandClick, { capture: true });
document.addEventListener("astro:before-swap", () => {
  clearOverlay(false);
});
