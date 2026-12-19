import { safeStorageGet, safeStorageSet } from "@/utils/client";
import { isSafeInternalPath } from "@/utils/withBase";

const BACK_URL_KEY = "backUrl";
const mobileMenuMedia = window.matchMedia("(max-width: 639px)");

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

  const backButton = document.querySelector<HTMLAnchorElement>("#back-button");
  if (!backButton) return;

  const stored = safeStorageGet(sessionStorage, getBackUrlKey());
  if (isSafeInternalPath(stored)) {
    backButton.href = stored;
  }
}

function setLangMenuOpen(open: boolean): void {
  const btn = document.getElementById("lang-btn");
  const menu = document.getElementById("lang-menu");
  if (!btn || !menu) return;

  btn.setAttribute("aria-expanded", String(open));
  menu.dataset.open = String(open);
  menu.setAttribute("aria-hidden", String(!open));
  menu.inert = !open;
}

function setMobileMenuOpen(open: boolean): void {
  const btn = document.getElementById("menu-btn");
  const menu = document.getElementById("menu-items");
  if (!btn || !menu) return;

  const isMobile = mobileMenuMedia.matches;
  const openLabel = btn.dataset.labelOpen ?? "Open menu";
  const closeLabel = btn.dataset.labelClose ?? "Close menu";

  btn.setAttribute("aria-expanded", String(open));
  btn.setAttribute("aria-label", open ? closeLabel : openLabel);
  menu.dataset.open = String(open);

  // Never mark the desktop inline navigation bar inert/hidden.
  if (isMobile) {
    menu.setAttribute("aria-hidden", String(!open));
    menu.inert = !open;
  } else {
    menu.removeAttribute("aria-hidden");
    menu.inert = false;
  }

  if (!open) {
    setLangMenuOpen(false);
  }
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
    setMobileMenuOpen(false);
    menu.removeAttribute("aria-hidden");
    menu.inert = false;
  }
}

mobileMenuMedia.addEventListener("change", syncMobileMenuA11y);

// Single capture-phase listener handles mobile menu toggle, language dropdown, and skip-to-content before ClientRouter.
document.addEventListener(
  "click",
  event => {
    if (!(event.target instanceof Element)) return;

    const langBtn = event.target.closest<HTMLButtonElement>("#lang-btn");
    if (langBtn) {
      const isOpen = langBtn.getAttribute("aria-expanded") === "true";
      setLangMenuOpen(!isOpen);
      return;
    }

    if (
      event.target.closest("#lang-menu a") ||
      !event.target.closest(".lang-switcher")
    ) {
      setLangMenuOpen(false);
    }

    const menuBtn = event.target.closest<HTMLButtonElement>("#menu-btn");
    if (menuBtn) {
      const isOpen = menuBtn.getAttribute("aria-expanded") === "true";
      setMobileMenuOpen(!isOpen);
      return;
    }

    if (
      mobileMenuMedia.matches &&
      (event.target.closest("#menu-items a") ||
        !event.target.closest("#nav-menu"))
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
        {
          once: true,
        }
      );
      target.focus();
      target.scrollIntoView();
    }
  },
  { capture: true }
);

document.addEventListener("keydown", event => {
  const langMenu = document.getElementById("lang-menu");
  const langBtn = document.getElementById("lang-btn");
  const menuBtn = document.getElementById("menu-btn");

  const isLangOpen = langMenu?.dataset.open === "true";
  const isMobileOpen =
    mobileMenuMedia.matches &&
    menuBtn?.getAttribute("aria-expanded") === "true";

  if (event.key === "Escape") {
    if (isLangOpen && langBtn) {
      setLangMenuOpen(false);
      langBtn.focus();
      return;
    }
    if (isMobileOpen && menuBtn) {
      setMobileMenuOpen(false);
      menuBtn.focus();
      return;
    }
  }

  if (!langMenu || !langBtn) return;

  const inSwitcher =
    event.target instanceof Element &&
    Boolean(event.target.closest(".lang-switcher"));

  if (!inSwitcher) return;

  const items = Array.from(
    langMenu.querySelectorAll<HTMLAnchorElement>('[role^="menuitem"]')
  );
  if (items.length === 0) return;

  const isTrigger = document.activeElement === langBtn;
  if (isTrigger && (event.key === "Enter" || event.key === " ")) {
    if (!isLangOpen) {
      event.preventDefault();
      setLangMenuOpen(true);
      const checked = items.find(
        el => el.getAttribute("aria-checked") === "true"
      );
      (checked ?? items[0])?.focus();
    }
    return;
  }

  if (event.key === "Home" || event.key === "End") {
    if (!isLangOpen) return;
    event.preventDefault();
    items[event.key === "Home" ? 0 : items.length - 1]?.focus();
    return;
  }

  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    if (!isLangOpen) {
      setLangMenuOpen(true);
      items[event.key === "ArrowDown" ? 0 : items.length - 1]?.focus();
      return;
    }
    const idx = items.indexOf(document.activeElement as HTMLAnchorElement);
    const delta = event.key === "ArrowDown" ? 1 : -1;
    const nextIdx =
      idx === -1
        ? delta > 0
          ? 0
          : items.length - 1
        : (idx + delta + items.length) % items.length;
    items[nextIdx]?.focus();
  }
});

document.addEventListener("focusout", event => {
  const next = event.relatedTarget;
  if (!(next instanceof Node)) return;

  const switcher = document.querySelector(".lang-switcher");
  if (switcher && !switcher.contains(next)) {
    setLangMenuOpen(false);
  }

  if (mobileMenuMedia.matches) {
    const nav = document.getElementById("nav-menu");
    if (nav && !nav.contains(next)) {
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
    prepEvent.sourceElement?.closest("#back-button, [data-transition-back]")
  ) {
    prepEvent.direction = "back";
  }
  syncHeaderTransitionPin();
  prepEvent.signal?.addEventListener("abort", clearHeaderTransitionPin, {
    once: true,
  });
});
document.addEventListener("astro:before-swap", event => {
  setLangMenuOpen(false);
  setMobileMenuOpen(false);
  document.documentElement.dataset.navigated = "true";
  const swapEvent = event as Event & { newDocument?: Document };
  if (swapEvent.newDocument) {
    swapEvent.newDocument.documentElement.dataset.navigated = "true";
  }
  syncHeaderTransitionPin(swapEvent.newDocument);
});
document.addEventListener("astro:after-swap", () => {
  document.documentElement.dataset.navigated = "true";
  syncBackNavigation();
  syncMobileMenuA11y();
});
document.addEventListener("astro:page-load", () => {
  clearHeaderTransitionPin();
  syncMobileMenuA11y();
});
