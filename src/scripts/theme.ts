import {
  safeStorageGet,
  safeStorageRemove,
  safeStorageSet,
} from "@/utils/client";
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

function reflect(): void {
  const root = document.firstElementChild;
  const isDark = themeValue === DARK;
  root?.setAttribute("data-theme", themeValue);
  root?.classList.toggle("dark", isDark);

  const btn = document.querySelector<HTMLElement>("#theme-btn");
  if (btn) {
    const label = isDark ? btn.dataset.labelToLight : btn.dataset.labelToDark;
    if (label) {
      btn.setAttribute("aria-label", label);
      btn.setAttribute("title", label);
    }
    btn.setAttribute("aria-pressed", String(isDark));
  }

  const bg = window.getComputedStyle(document.body).backgroundColor;
  document
    .querySelector("meta[name='theme-color']")
    ?.setAttribute("content", bg);
}

reflect();

// Delegated click listener avoids re-binding on every View Transitions swap.
document.addEventListener("click", event => {
  if (!(event.target instanceof Element)) return;
  if (!event.target.closest("#theme-btn")) return;
  themeValue = themeValue === LIGHT ? DARK : LIGHT;
  persist();
});

document.addEventListener("astro:after-swap", reflect);

// Carry the theme-color value across View Transitions to prevent the
// Android navigation bar from flashing during page transitions.
document.addEventListener("astro:before-swap", event => {
  const color = document
    .querySelector("meta[name='theme-color']")
    ?.getAttribute("content");
  if (color) {
    (event as { newDocument: Document }).newDocument
      .querySelector("meta[name='theme-color']")
      ?.setAttribute("content", color);
  }
});

colorSchemeQuery.addEventListener("change", ({ matches }) => {
  themeValue = matches ? DARK : LIGHT;
  persist();
});
