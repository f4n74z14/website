import "@m3e/web/core";
import "@m3e/web/button";
import "@m3e/web/card";
import "@m3e/web/divider";
import "@m3e/web/icon-button";
import { patchMenuMotion } from "@/scripts/menus";

// @m3e/web sets box-shadow on both .base and <m3e-elevation> for actionable cards.
const ACTIONABLE_CARD_SHADOW_FIX =
  ":host([actionable]) .base { box-shadow: none; }";

// Springy MD3E handle morph & subtle track thickness polish for the audio seekbar.
const SEEKBAR_SPRING_CSS = `
  .handle {
    transform-origin: center;
    transition:
      width var(--duration-spatial-fast, 350ms) var(--spring-spatial-fast, cubic-bezier(0.38, 1.56, 0.22, 1)),
      transform var(--duration-spatial-fast, 350ms) var(--spring-spatial-fast, cubic-bezier(0.38, 1.56, 0.22, 1)),
      background-color var(--duration-effects-fast, 150ms) var(--spring-effects-fast, cubic-bezier(0.31, 0.94, 0.34, 1));
  }
  @media (hover: hover) {
    :host(:not([aria-disabled="true"]):hover) .handle {
      transform: scaleY(1.18);
    }
    :host(:not([aria-disabled="true"]):hover) .remaining,
    :host(:not([aria-disabled="true"]):hover) .buffer {
      height: calc(var(--_seekbar-track-height) + 1px);
      top: calc(50% - (var(--_seekbar-track-height) + 1px) / 2);
    }
  }
  :host,
  :host(:focus),
  :host(:focus-visible) {
    outline: none;
  }
  :host([data-pointer-focused="true"]) .focus-ring {
    display: none !important;
  }
  :host(:not([aria-disabled="true"]):focus-visible) .track:not(.pointer-focused) .handle,
  :host(:not([aria-disabled="true"])) .thumb.dragging .handle,
  :host(:not([aria-disabled="true"])[data-dragging="true"]) .handle {
    transform: scaleY(1.32);
  }
  .remaining,
  .buffer {
    transition:
      height var(--duration-spatial-fast, 350ms) var(--spring-spatial-fast, cubic-bezier(0.38, 1.56, 0.22, 1)),
      top var(--duration-spatial-fast, 350ms) var(--spring-spatial-fast, cubic-bezier(0.38, 1.56, 0.22, 1));
  }
  @media (prefers-reduced-motion: reduce) {
    .handle,
    .remaining,
    .buffer {
      transition: none !important;
      transform: none !important;
    }
  }
`;

// Tooltip enter, exit, and FLIP motion are driven smoothly via JS springs so top-layer
// popovers animate identically in Firefox and Chromium without relying on CSS overlay allow-discrete.
const TOOLTIP_MOTION_CSS = `
  .base,
  .base:popover-open {
    transition: none !important;
  }
  :host([data-tooltip-anim="prep"]) .base {
    opacity: 0 !important;
  }
`;

// Menu enter and exit motion are driven smoothly via JS springs so top-layer
// popovers animate reliably in Firefox and Chromium without relying on overlay allow-discrete.
const MENU_MOTION_CSS = `
  :host,
  :host(:popover-open) {
    animation: none !important;
    transition: none !important;
  }
  :host(:not(:is(:state(--no-animate), :--no-animate))) {
    transition: border-radius var(--duration-effects-fast, 150ms)
      var(--spring-effects-fast, cubic-bezier(0.31, 0.94, 0.34, 1)) !important;
  }
  :host(:not([submenu])),
  :host(:not([submenu]):popover-open),
  :host(
    :not([submenu]):is(:state(--closing-submenus), :--closing-submenus):not(
      :popover-open
    )
  ) {
    transform: none;
  }
  :host([data-menu-anim="prep"]) {
    opacity: 0 !important;
  }
  :host(:popover-open) {
    display: block !important;
  }
`;

let cardFixSheet: CSSStyleSheet | null = null;
let seekbarSpringSheet: CSSStyleSheet | null = null;
let tooltipMotionSheet: CSSStyleSheet | null = null;
let menuMotionSheet: CSSStyleSheet | null = null;

function patchElementStyles(
  tag: string,
  cssText: string,
  existing: CSSStyleSheet | null,
  selector: string
): CSSStyleSheet | null {
  const Sheet = window.CSSStyleSheet;
  const Ctor = customElements.get(tag) as
    (typeof HTMLElement & { elementStyles?: unknown[] }) | undefined;
  if (!Sheet || !Ctor) return existing;

  let sheet = existing;
  if (!sheet) {
    sheet = new Sheet();
    sheet.replaceSync(cssText);
    if (Array.isArray(Ctor.elementStyles)) {
      Ctor.elementStyles.push(sheet);
    }
  }

  for (const el of document.querySelectorAll(selector)) {
    const root = el.shadowRoot;
    if (
      root &&
      Array.isArray(root.adoptedStyleSheets) &&
      !root.adoptedStyleSheets.includes(sheet)
    ) {
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    }
  }
  return sheet;
}

function deduplicateActionableCardShadows(): void {
  cardFixSheet = patchElementStyles(
    "m3e-card",
    ACTIONABLE_CARD_SHADOW_FIX,
    cardFixSheet,
    "m3e-card[actionable]"
  );
}

function enhanceSeekbarSpring(): void {
  seekbarSpringSheet = patchElementStyles(
    "m3e-seekbar",
    SEEKBAR_SPRING_CSS,
    seekbarSpringSheet,
    "m3e-seekbar"
  );
}

function enhanceTooltipMotion(): void {
  tooltipMotionSheet = patchElementStyles(
    "m3e-rich-tooltip",
    TOOLTIP_MOTION_CSS,
    tooltipMotionSheet,
    "m3e-rich-tooltip"
  );
}

function enhanceMenuMotion(): void {
  menuMotionSheet = patchElementStyles(
    "m3e-menu",
    MENU_MOTION_CSS,
    menuMotionSheet,
    "m3e-menu"
  );
}

const LAZY_COMPONENTS: Array<{
  selector: string;
  key: string;
  load: () => Promise<unknown>;
  onScroll?: boolean;
}> = [
  {
    selector: "m3e-breadcrumb, m3e-breadcrumb-item",
    key: "breadcrumb",
    load: () => import("@m3e/web/breadcrumb"),
  },
  {
    selector: "m3e-assist-chip, m3e-chip-set",
    key: "chips",
    load: () => import("@m3e/web/chips"),
  },
  {
    selector: "m3e-avatar",
    key: "avatar",
    load: () => import("@m3e/web/avatar"),
  },
  {
    selector: "m3e-badge",
    key: "badge",
    load: () => import("@m3e/web/badge"),
  },
  {
    selector: "m3e-heading",
    key: "heading",
    load: () => import("@m3e/web/heading"),
  },
  {
    selector: "m3e-rich-tooltip, m3e-tooltip",
    key: "tooltip",
    load: () => ensureTooltipsM3e(),
  },
  {
    selector: "m3e-fab",
    key: "fab",
    load: () => import("@m3e/web/fab"),
    onScroll: true,
  },
  {
    selector: "m3e-linear-progress-indicator, m3e-circular-progress-indicator",
    key: "progress-indicator",
    load: () => import("@m3e/web/progress-indicator"),
    onScroll: true,
  },
];

const loadedKeys = new Set<string>();
let musicPlayerM3ePromise: Promise<void> | null = null;
let menuM3ePromise: Promise<void> | null = null;
let tooltipsM3ePromise: Promise<void> | null = null;
let scrollListenerAttached = false;

export function ensureMusicPlayerM3e(): Promise<void> {
  if (!musicPlayerM3ePromise) {
    musicPlayerM3ePromise = Promise.all([
      import("@m3e/web/loading-indicator"),
      import("@m3e/web/seekbar"),
      import("@m3e/web/slider"),
    ]).then(() => {
      enhanceSeekbarSpring();
    });
  }
  return musicPlayerM3ePromise;
}

export function ensureMenuM3e(): Promise<void> {
  if (!menuM3ePromise) {
    menuM3ePromise = import("@m3e/web/menu").then(() => {
      enhanceMenuMotion();
      patchMenuMotion();
    });
  }
  return menuM3ePromise;
}

export function ensureTooltipsM3e(): Promise<void> {
  if (!tooltipsM3ePromise) {
    tooltipsM3ePromise = import("@m3e/web/tooltip").then(() => {
      enhanceTooltipMotion();
    });
  }
  return tooltipsM3ePromise;
}

function loadScrollComponents(): void {
  scrollListenerAttached = false;
  for (const entry of LAZY_COMPONENTS) {
    if (
      !entry.onScroll ||
      loadedKeys.has(entry.key) ||
      !document.querySelector(entry.selector)
    ) {
      continue;
    }
    loadedKeys.add(entry.key);
    void entry.load();
  }
}

function loadPresentLazyComponents(): void {
  let needsScrollListener = false;

  for (const entry of LAZY_COMPONENTS) {
    if (loadedKeys.has(entry.key) || !document.querySelector(entry.selector)) {
      continue;
    }
    if (entry.onScroll) {
      if (window.scrollY > 0) {
        loadedKeys.add(entry.key);
        void entry.load();
      } else {
        needsScrollListener = true;
      }
    } else {
      loadedKeys.add(entry.key);
      void entry.load();
    }
  }

  if (needsScrollListener && !scrollListenerAttached) {
    scrollListenerAttached = true;
    window.addEventListener("scroll", loadScrollComponents, {
      passive: true,
      once: true,
    });
  }
}

function warmInteractiveM3e(event: Event): void {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  if (target.closest("#lang-btn")) {
    void ensureMenuM3e();
  }
  if (target.closest("abbr.custom-tooltip")) {
    void ensureTooltipsM3e();
  }
}

document.addEventListener("pointerover", warmInteractiveM3e, { passive: true });
document.addEventListener("focusin", warmInteractiveM3e, { passive: true });

deduplicateActionableCardShadows();
loadPresentLazyComponents();

document.addEventListener("astro:page-load", () => {
  deduplicateActionableCardShadows();
  enhanceSeekbarSpring();
  enhanceTooltipMotion();
  enhanceMenuMotion();
  loadPresentLazyComponents();
});
