import { navigate } from "astro:transitions/client";
import { ensureMenuM3e } from "@/scripts/m3e";
import {
  animatePopoverEnter,
  animatePopoverExit,
  cancelPopoverMotion,
  forceCloseOverlay,
  isOverlayOpenLike,
  isPopoverExiting,
} from "@/scripts/menus";
import { readLiveVisualState } from "@/scripts/motion";
import { safeStorageGet, safeStorageSet } from "@/utils/client";
import { isSafeInternalPath } from "@/utils/withBase";

const BACK_URL_KEY = "backUrl";
const VT_GUARD_KEY = Symbol("view-transition-guard");
const mobileMenuMedia = window.matchMedia("(max-width: 767px)");

function createFallbackViewTransition(
  updateCallback?: () => Promise<void> | void
): ViewTransition {
  const updateCallbackDone = Promise.resolve().then(() => updateCallback?.());
  const settled = updateCallbackDone.catch(() => {});
  return {
    updateCallbackDone,
    ready: settled,
    finished: settled,
    skipTransition: () => {},
    types: new Set(),
  } as ViewTransition;
}

function installViewTransitionGuard(): void {
  if (typeof document.startViewTransition !== "function") return;
  const doc = document as Document & { [VT_GUARD_KEY]?: boolean };
  if (doc[VT_GUARD_KEY]) return;
  doc[VT_GUARD_KEY] = true;

  const nativeStart = document.startViewTransition.bind(document);
  document.startViewTransition = ((
    callbackOptions?:
      | ViewTransitionUpdateCallback
      | { update?: ViewTransitionUpdateCallback }
  ): ViewTransition => {
    const runUpdate =
      typeof callbackOptions === "function"
        ? callbackOptions
        : callbackOptions?.update;
    if (document.visibilityState === "hidden") {
      return createFallbackViewTransition(runUpdate);
    }
    try {
      const transition = nativeStart(
        callbackOptions as ViewTransitionUpdateCallback
      );
      transition.ready.catch(() => {});
      transition.finished.catch(() => {});
      return transition;
    } catch {
      return createFallbackViewTransition(runUpdate);
    }
  }) as typeof document.startViewTransition;
}

installViewTransitionGuard();

let pendingBackTransition = false;
let backTransitionTimer: number | undefined;
let backTransitionGen = 0;

function getBackUrlKey(): string {
  const lang = document.documentElement.lang.trim();
  return lang ? `${BACK_URL_KEY}:${lang}` : BACK_URL_KEY;
}

export function setBackUrl(url: string): void {
  if (!isSafeInternalPath(url)) return;
  safeStorageSet(sessionStorage, getBackUrlKey(), url);
}

function syncBackNavigation(): void {
  const mainContent = document.getElementById("main-content");
  const pageBackUrl = mainContent?.dataset.backurl;
  if (pageBackUrl) {
    setBackUrl(pageBackUrl);
  }

  const backButton = document.querySelector<HTMLElement & { href?: string }>(
    "#back-button"
  );
  if (!backButton) return;

  const stored = safeStorageGet(sessionStorage, getBackUrlKey());
  if (isSafeInternalPath(stored)) {
    backButton.setAttribute("href", stored);
    backButton.href = stored;
  }
}

function closestAcrossShadow(
  target: EventTarget | null,
  selector: string
): Element | null {
  let node: Node | null = target instanceof Node ? target : null;
  while (node) {
    if (node instanceof Element) {
      const match = node.closest(selector);
      if (match) return match;
      if (node.assignedSlot) {
        node = node.assignedSlot;
        continue;
      }
    }
    const root = node.getRootNode();
    if (root instanceof ShadowRoot) {
      node = root.host;
    } else {
      break;
    }
  }
  return null;
}

function markPendingBackTransition(target: EventTarget | null): void {
  const backTrigger = closestAcrossShadow(
    target,
    "#back-button, [data-transition-back]"
  );
  if (
    !backTrigger ||
    backTrigger.hasAttribute("disabled") ||
    backTrigger.getAttribute("aria-disabled") === "true"
  ) {
    return;
  }
  pendingBackTransition = true;
  const gen = ++backTransitionGen;
  if (backTransitionTimer !== undefined) {
    window.clearTimeout(backTransitionTimer);
  }
  backTransitionTimer = window.setTimeout(() => {
    if (gen !== backTransitionGen) return;
    pendingBackTransition = false;
    backTransitionTimer = undefined;
  }, 150);
}

function closeLangMenu(): void {
  const menu = document.getElementById("lang-menu") as {
    hide?: (restoreFocus?: boolean) => void;
  } | null;
  menu?.hide?.(false);
}

function setMobileMenuOpen(
  open: boolean,
  options?: { immediate?: boolean }
): void {
  const btn = document.getElementById("menu-btn");
  const menu = document.getElementById("menu-items");
  if (!btn || !menu) return;

  const isMobile = mobileMenuMedia.matches;
  const openLabel = btn.dataset.labelOpen ?? "Open menu";
  const closeLabel = btn.dataset.labelClose ?? "Close menu";
  const origin =
    document.documentElement.dir === "rtl" ? "top left" : "top right";

  btn.setAttribute("aria-expanded", String(open));
  btn.setAttribute("aria-label", open ? closeLabel : openLabel);

  if (!isMobile || options?.immediate) {
    forceCloseOverlay(menu);
    menu.dataset.open = String(open);
    if (isMobile) {
      menu.setAttribute("aria-hidden", String(!open));
      menu.inert = !open;
    } else {
      menu.removeAttribute("aria-hidden");
      menu.inert = false;
    }
    if (!open) closeLangMenu();
    return;
  }

  if (open) {
    const wasExiting = isPopoverExiting(menu);
    if (isOverlayOpenLike(menu) && !wasExiting) return;
    const resumeState = wasExiting ? readLiveVisualState(menu) : null;
    if (wasExiting) cancelPopoverMotion(menu, { preserveStyles: true });
    menu.dataset.open = "true";
    menu.setAttribute("aria-hidden", "false");
    menu.inert = false;
    animatePopoverEnter(
      menu,
      resumeState ?? { x: 0, y: -12, sx: 0.88, sy: 0.88, o: 0 },
      origin
    );
    return;
  }

  closeLangMenu();
  menu.setAttribute("aria-hidden", "true");
  menu.inert = true;
  if (
    (!isOverlayOpenLike(menu) && menu.dataset.open !== "true") ||
    isPopoverExiting(menu)
  ) {
    return;
  }

  animatePopoverExit(
    menu,
    { x: 0, y: -12, sx: 0.88, sy: 0.88 },
    () => {
      menu.dataset.open = "false";
    },
    { origin }
  );
}

function syncMobileMenuA11y(): void {
  const btn = document.getElementById("menu-btn");
  const menu = document.getElementById("menu-items");
  if (!btn || !menu) return;

  const isOpen = btn.getAttribute("aria-expanded") === "true";
  if (mobileMenuMedia.matches) {
    menu.setAttribute("aria-hidden", String(!isOpen));
    menu.inert = !isOpen;
  } else {
    setMobileMenuOpen(false, { immediate: true });
    menu.removeAttribute("aria-hidden");
    menu.inert = false;
  }
}

mobileMenuMedia.addEventListener("change", syncMobileMenuA11y);

document.addEventListener(
  "click",
  event => {
    if (
      !event.defaultPrevented &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey &&
      event.button === 0
    ) {
      markPendingBackTransition(event.target);
    }

    if (!(event.target instanceof Element)) return;

    const langItem = event.target.closest<HTMLElement>(
      "#lang-menu m3e-menu-item-radio[data-href]"
    );
    if (langItem) {
      const href = langItem.dataset.href;
      closeLangMenu();
      setMobileMenuOpen(false);
      if (
        href &&
        !langItem.hasAttribute("disabled") &&
        !langItem.hasAttribute("checked")
      ) {
        void navigate(href);
      }
      return;
    }

    const langBtn = event.target.closest<HTMLElement>("#lang-btn");
    if (langBtn && !customElements.get("m3e-menu")) {
      event.preventDefault();
      event.stopPropagation();
      void ensureMenuM3e()
        .then(() => customElements.whenDefined("m3e-menu"))
        .then(async () => {
          const menu = document.getElementById("lang-menu") as {
            show?: (trigger?: HTMLElement) => Promise<void> | void;
            updateComplete?: Promise<boolean>;
          } | null;
          await menu?.updateComplete;
          if (langBtn.isConnected) {
            void menu?.show?.(langBtn);
          }
        });
      return;
    }

    const menuBtn = event.target.closest<HTMLElement>("#menu-btn");
    if (menuBtn) {
      const isOpen = menuBtn.getAttribute("aria-expanded") === "true";
      if (!isOpen) void ensureMenuM3e();
      setMobileMenuOpen(!isOpen);
      return;
    }

    if (
      mobileMenuMedia.matches &&
      (event.target.closest(
        "#menu-items a, #menu-items m3e-button:not(#lang-btn), #menu-items m3e-icon-button"
      ) ||
        (!event.target.closest("#nav-menu") &&
          !event.target.closest("#lang-menu")))
    ) {
      setMobileMenuOpen(false);
    }

    const skipLink =
      event.target.closest<HTMLAnchorElement>("#skip-to-content");
    if (
      skipLink &&
      !event.defaultPrevented &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      event.button === 0
    ) {
      const target = document.getElementById("main-content");
      if (!target) return;
      event.preventDefault();
      target.setAttribute("tabindex", "-1");
      target.addEventListener(
        "blur",
        () => target.removeAttribute("tabindex"),
        { once: true }
      );
      target.focus();
      target.scrollIntoView();
    }
  },
  { capture: true }
);

document.addEventListener(
  "keydown",
  event => {
    if (
      (event.key === "Enter" || event.key === " ") &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey
    ) {
      markPendingBackTransition(event.target);
    }

    if (event.key === "Escape") {
      const menuBtn = document.getElementById("menu-btn");
      const isMobileOpen =
        mobileMenuMedia.matches &&
        menuBtn?.getAttribute("aria-expanded") === "true";
      const langMenu = document.getElementById("lang-menu") as {
        isOpen?: boolean;
      } | null;

      if (isMobileOpen && !langMenu?.isOpen && menuBtn) {
        setMobileMenuOpen(false);
        menuBtn.focus();
      }
    }
  },
  { capture: true }
);

document.addEventListener("focusout", event => {
  const next = event.relatedTarget;
  if (!(next instanceof Node)) return;

  if (mobileMenuMedia.matches) {
    const nav = document.getElementById("nav-menu");
    const langMenu = document.getElementById("lang-menu");
    if (nav && !nav.contains(next) && !langMenu?.contains(next)) {
      setMobileMenuOpen(false);
    }
  }
});

function clearHeaderTransitionPin(): void {
  const header = document.querySelector<HTMLElement>("[data-site-header]");
  if (header?.style.viewTransitionName) {
    header.style.viewTransitionName = "";
  }
}

function syncHeaderTransitionPin(newDocument?: Document): void {
  const header = document.querySelector<HTMLElement>("[data-site-header]");
  if (!header) return;

  const rect = header.getBoundingClientRect();
  const isMenuOpen =
    header.querySelector("#menu-btn")?.getAttribute("aria-expanded") === "true";
  const isPinnedAtTop = !isMenuOpen && rect.top >= -4 && rect.bottom > 0;
  const name = isPinnedAtTop ? "site-header" : "";
  header.style.viewTransitionName = name;

  const nextHeader =
    newDocument?.querySelector<HTMLElement>("[data-site-header]");
  if (nextHeader) {
    nextHeader.style.viewTransitionName = name;
  }
}

syncBackNavigation();
syncMobileMenuA11y();
document.addEventListener("astro:before-preparation", event => {
  const prepEvent = event as Event & {
    sourceElement?: Element;
    direction?: string;
    signal?: AbortSignal;
  };
  if (
    pendingBackTransition ||
    prepEvent.sourceElement?.closest("#back-button, [data-transition-back]")
  ) {
    prepEvent.direction = "back";
  }
  pendingBackTransition = false;
  if (backTransitionTimer !== undefined) {
    window.clearTimeout(backTransitionTimer);
    backTransitionTimer = undefined;
  }
  syncHeaderTransitionPin();
  prepEvent.signal?.addEventListener("abort", clearHeaderTransitionPin, {
    once: true,
  });
});
document.addEventListener("astro:before-swap", event => {
  pendingBackTransition = false;
  closeLangMenu();
  setMobileMenuOpen(false, { immediate: true });
  document.documentElement.dataset.navigated = "true";
  const swapEvent = event as Event & { newDocument?: Document };
  if (swapEvent.newDocument) {
    swapEvent.newDocument.documentElement.dataset.navigated = "true";
  }
  syncHeaderTransitionPin(swapEvent.newDocument);
});
document.addEventListener("astro:after-swap", () => {
  pendingBackTransition = false;
  document.documentElement.dataset.navigated = "true";
  syncBackNavigation();
  syncMobileMenuA11y();
});
document.addEventListener("astro:page-load", () => {
  pendingBackTransition = false;
  clearHeaderTransitionPin();
  syncMobileMenuA11y();
});
