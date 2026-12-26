import {
  EASE_DRAWER,
  prefersReducedMotion,
  readCssDurationMs,
  readCssMotionVar,
  safeStorageGet,
  safeStorageRemove,
  safeStorageSet,
  triggerHapticTick,
} from "@/utils/client";
import { runWaapi } from "@/scripts/motion";
import { ensures, isPositiveFinite } from "@/utils/contract";
import { computeCircularWipeRadius } from "@/utils/motion";
import {
  DARK,
  LIGHT,
  THEME_KEY,
  getThemeOverride,
  isTheme,
  resolveTheme,
  type Theme,
} from "@/utils/theme";

const colorSchemeQuery = window.matchMedia("(prefers-color-scheme: dark)");

function getSystemTheme(): Theme {
  return colorSchemeQuery.matches ? DARK : LIGHT;
}

declare global {
  interface Window {
    __theme?: { value?: string };
  }
}

// Reuse the value already set by the inline FOUC-prevention script if available.
const preloadedTheme = window.__theme?.value;

let themeValue: Theme = isTheme(preloadedTheme)
  ? preloadedTheme
  : resolveTheme(
      safeStorageGet(localStorage, THEME_KEY),
      colorSchemeQuery.matches
    );

function persist(): void {
  const override = getThemeOverride(themeValue, getSystemTheme());
  if (override) {
    safeStorageSet(localStorage, THEME_KEY, override);
  } else {
    safeStorageRemove(localStorage, THEME_KEY);
  }
  reflect();
}

let themeColorRaf = 0;

function syncThemeColorMeta(): void {
  if (themeColorRaf) return;
  themeColorRaf = requestAnimationFrame(() => {
    themeColorRaf = 0;
    const bg = window.getComputedStyle(document.body).backgroundColor;
    document
      .querySelector("meta[name='theme-color']")
      ?.setAttribute("content", bg);
  });
}

function reflect(): void {
  const root = document.firstElementChild;
  const isDark = themeValue === DARK;
  if (root?.getAttribute("data-theme") !== themeValue) {
    root?.setAttribute("data-theme", themeValue);
  }
  if (root && root.classList.contains("dark") !== isDark) {
    root.classList.toggle("dark", isDark);
  }

  const btn = document.querySelector<HTMLElement>("#theme-btn");
  if (btn) {
    const label = isDark ? btn.dataset.labelToLight : btn.dataset.labelToDark;
    if (label) {
      btn.setAttribute("aria-label", label);
      btn.setAttribute("title", label);
    }
    btn.setAttribute("aria-pressed", String(isDark));
  }

  syncThemeColorMeta();
}

reflect();

let activeThemeTransition: ViewTransition | null = null;
let activeWipeAnim: Animation | null = null;
let wipeGeneration = 0;

function clearThemeTransition(): void {
  wipeGeneration += 1;
  activeWipeAnim?.cancel();
  activeWipeAnim = null;
  if (activeThemeTransition) {
    try {
      activeThemeTransition.skipTransition();
    } catch {
      // Ignore if the ViewTransition has already finished or been skipped.
    }
    activeThemeTransition = null;
  }
  delete document.documentElement.dataset.themeTransition;
}

function toggleThemeWithWipe(btn: HTMLElement): void {
  const nextTheme: Theme = themeValue === LIGHT ? DARK : LIGHT;
  triggerHapticTick(8);

  const startVt = document.startViewTransition?.bind(document);
  if (prefersReducedMotion() || !startVt) {
    themeValue = nextTheme;
    persist();
    return;
  }

  const rect = btn.getBoundingClientRect();
  const x = rect.width > 0 ? rect.left + rect.width / 2 : window.innerWidth / 2;
  const y = rect.height > 0 ? rect.top + rect.height / 2 : 0;
  const endRadius = computeCircularWipeRadius(
    x,
    y,
    window.innerWidth,
    window.innerHeight
  );
  ensures(
    isPositiveFinite(endRadius),
    `Theme wipe radius must be positive finite, got ${endRadius}`
  );

  clearThemeTransition();
  const gen = ++wipeGeneration;

  const root = document.documentElement;
  root.dataset.themeTransition = "true";
  const transition = startVt(() => {
    themeValue = nextTheme;
    persist();
  });
  activeThemeTransition = transition;

  transition.ready.then(
    () => {
      if (gen !== wipeGeneration || activeThemeTransition !== transition) {
        return;
      }
      const durationMs = readCssDurationMs(
        "--duration-spatial-default",
        460,
        root
      );
      const easing = readCssMotionVar("--ease-out-expo", EASE_DRAWER, root);
      activeWipeAnim = runWaapi(
        root,
        {
          clipPath: [
            `circle(0px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`,
            `circle(${endRadius.toFixed(1)}px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`,
          ],
        },
        durationMs,
        {
          easing,
          fill: "forwards",
          pseudoElement: "::view-transition-new(root)",
        }
      );
    },
    () => {}
  );

  transition.finished.finally(() => {
    if (gen !== wipeGeneration || activeThemeTransition !== transition) return;
    activeWipeAnim?.cancel();
    activeWipeAnim = null;
    activeThemeTransition = null;
    delete root.dataset.themeTransition;
  });
}

// Delegated click listener avoids re-binding on every View Transitions swap.
document.addEventListener("click", event => {
  if (!(event.target instanceof Element)) return;
  const btn = event.target.closest<HTMLElement>("#theme-btn");
  if (!btn) return;
  toggleThemeWithWipe(btn);
});

document.addEventListener("astro:after-swap", reflect);

// Carry theme state across View Transitions before Astro swaps <html> attributes.
document.addEventListener("astro:before-swap", event => {
  clearThemeTransition();
  const newDoc = (event as Event & { newDocument?: Document }).newDocument;
  if (!newDoc) return;
  const root = newDoc.documentElement;
  const isDark = themeValue === DARK;
  if (root.getAttribute("data-theme") !== themeValue) {
    root.setAttribute("data-theme", themeValue);
  }
  root.classList.toggle("dark", isDark);

  const color = document
    .querySelector("meta[name='theme-color']")
    ?.getAttribute("content");
  if (color) {
    newDoc
      .querySelector("meta[name='theme-color']")
      ?.setAttribute("content", color);
  }
});

colorSchemeQuery.addEventListener("change", ({ matches }) => {
  themeValue = matches ? DARK : LIGHT;
  persist();
});
