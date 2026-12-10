import { safeStorageGet, safeStorageSet } from "@/utils/client";
import { isSafeInternalPath } from "@/utils/withBase";

const BACK_URL_KEY = "backUrl";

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

    if (event.target.closest("#lang-menu a")) {
      setLangMenuOpen(false);
    } else if (!event.target.closest(".lang-switcher")) {
      setLangMenuOpen(false);
    }

    const menuBtn = event.target.closest<HTMLButtonElement>("#menu-btn");
    if (menuBtn) {
      const menuItems = document.getElementById("menu-items");
      const menuIcon = document.getElementById("menu-icon");
      const closeIcon = document.getElementById("close-icon");
      if (!menuItems || !menuIcon || !closeIcon) return;

      const isOpen = menuBtn.getAttribute("aria-expanded") === "true";
      const openLabel = menuBtn.dataset.labelOpen ?? "Open menu";
      const closeLabel = menuBtn.dataset.labelClose ?? "Close menu";

      menuBtn.setAttribute("aria-expanded", String(!isOpen));
      menuBtn.setAttribute("aria-label", isOpen ? openLabel : closeLabel);
      menuItems.classList.toggle("hidden");
      menuItems.classList.toggle("grid");
      menuIcon.classList.toggle("hidden");
      closeIcon.classList.toggle("hidden");
      return;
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
  const menu = document.getElementById("lang-menu");
  const btn = document.getElementById("lang-btn");
  if (!menu || !btn) return;

  const isOpen = menu.dataset.open === "true";
  const inSwitcher =
    event.target instanceof Element &&
    Boolean(event.target.closest(".lang-switcher"));

  if (event.key === "Escape" && isOpen) {
    setLangMenuOpen(false);
    btn.focus();
    return;
  }

  if (!inSwitcher) return;

  const items = Array.from(
    menu.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]')
  );
  if (items.length === 0) return;

  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    if (!isOpen) {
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

syncBackNavigation();
document.addEventListener("astro:before-swap", () => setLangMenuOpen(false));
document.addEventListener("astro:after-swap", syncBackNavigation);
