import { prefersReducedMotion, readDatasetJson } from "@/utils/client";
import { ensures, invariant } from "@/utils/contract";
import {
  bindSwipeToDismiss,
  readLiveVisualState,
  readScrollProgress,
  subscribeScrollMetrics,
} from "@/scripts/motion";
import {
  animatePopoverEnter,
  animatePopoverExit,
  canHidePopover,
  canShowPopover,
  cancelPopoverMotion,
  forceCloseOverlay,
  getPopoverMotionState,
  hideTopLayerPopover,
  isOverlayOpenLike,
  isPopoverExiting,
  showTopLayerPopover,
} from "@/scripts/menus";
import { initLightbox, type LightboxStrings } from "./lightbox";

type PostStrings = LightboxStrings & {
  zoomImageGeneral: string;
  linkToSection: string;
};

const DEFAULT_STRINGS: PostStrings = {
  zoomImage: "Zoom image: {{alt}}",
  zoomImageGeneral: "Zoom image",
  imagePreviewGeneral: "Image preview",
  imagePreview: "Image preview: {{alt}}",
  closeImagePreview: "Close preview",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  resetZoom: "Reset zoom",
  linkToSection: "Link to {{title}}",
};

function scrollToTop(): void {
  window.scrollTo({
    left: 0,
    top: 0,
    behavior: prefersReducedMotion() ? "auto" : "smooth",
  });
}

function centerActiveTocItem(list: HTMLElement | null, smooth: boolean): void {
  if (!list || list.scrollHeight <= list.clientHeight) return;
  const active = list.querySelector<HTMLElement>("[aria-current]");
  if (!active) return;

  list.scrollTo({
    top: active.offsetTop - list.clientHeight / 2,
    behavior: smooth && !prefersReducedMotion() ? "smooth" : "auto",
  });
}

let cleanupPost: (() => void) | undefined;

function initPostPage(): void {
  cleanupPost?.();
  cleanupPost = undefined;

  const article = document.getElementById("article");
  if (!article) return;

  const strings = readDatasetJson(article, "i18n", DEFAULT_STRINGS);
  const cleanupLightbox = initLightbox(article, strings);

  const root = document.documentElement;
  const progressBar = document.getElementById("myBar");
  const fab = document.getElementById("post-fab");
  const fabButton = fab?.querySelector<HTMLElement>("m3e-fab, button") ?? null;
  const fabProgress = fab?.querySelector<HTMLElement & { value?: number }>(
    ".post-fab-progress"
  );
  const popover = document.getElementById("toc-popover");
  const sideToc = document.querySelector<HTMLElement>(".toc-side > nav");

  const decodeHash = (hash: string) => {
    const raw = hash.slice(1);
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  };

  const tocEntries = Array.from(
    document.querySelectorAll<HTMLAnchorElement>("[data-toc-nav] a[href^='#']")
  ).map(link => ({
    link,
    id: decodeHash(link.hash),
    list: link.closest<HTMLElement>(":is(.toc-side, .toc-popover) nav > ol"),
  }));

  const headings = [...new Set(tocEntries.map(e => e.id))]
    .map(id => document.getElementById(id))
    .filter((h): h is HTMLElement => h !== null);

  const opensToc = fabButton?.hasAttribute("data-has-toc") ?? false;
  const READING_LINE = 96;
  let lastVisible: boolean | null = null;
  let activeId: string | null = null;
  let frame = 0;
  let sideTocHidden = sideToc?.offsetWidth === 0;
  let fabHidden = fab ? fab.offsetWidth === 0 : false;

  const getPopoverOrigin = () =>
    root.dir === "rtl" ? "bottom left" : "bottom right";
  const isPopoverOpen = () =>
    Boolean(popover) &&
    (popover!.matches(":popover-open") || isOverlayOpenLike(popover!)) &&
    !isPopoverExiting(popover!);

  const closePopover = (options?: {
    immediate?: boolean;
    restoreFocus?: boolean;
  }) => {
    if (!canHidePopover(popover)) return;
    if (
      !popover.matches(":popover-open") &&
      !isOverlayOpenLike(popover) &&
      !isPopoverExiting(popover)
    ) {
      return;
    }
    if (opensToc) fabButton?.setAttribute("aria-expanded", "false");

    if (options?.immediate) {
      delete popover.dataset.popoverAnim;
      hideTopLayerPopover(popover);
      forceCloseOverlay(popover);
      return;
    }

    if (isPopoverExiting(popover)) return;

    if (options?.restoreFocus && popover.contains(document.activeElement)) {
      fabButton?.focus();
    }

    // Sample live composited state before cancelling any active spring or swipe offset.
    const activeState = getPopoverMotionState(popover);
    const startState = activeState ?? readLiveVisualState(popover);

    animatePopoverExit(
      popover,
      {
        x: 0,
        y: Math.max(10, startState.y + 12),
        sx: 0.9,
        sy: 0.9,
      },
      () => {
        hideTopLayerPopover(popover);
      },
      {
        origin: getPopoverOrigin(),
        startState,
      }
    );
  };

  const openPopover = () => {
    if (!canShowPopover(popover) || !opensToc) return;
    const wasExiting = isPopoverExiting(popover);
    const resumeState = wasExiting ? readLiveVisualState(popover) : null;

    if (wasExiting) {
      cancelPopoverMotion(popover, { preserveStyles: true });
    } else {
      cancelPopoverMotion(popover);
    }

    if (!popover.matches(":popover-open")) {
      if (!resumeState) {
        popover.dataset.popoverAnim = "prep";
      }
      try {
        showTopLayerPopover(popover);
        centerActiveTocItem(
          popover.querySelector<HTMLElement>("nav > ol") ?? null,
          false
        );
      } finally {
        delete popover.dataset.popoverAnim;
      }
    } else {
      centerActiveTocItem(
        popover.querySelector<HTMLElement>("nav > ol") ?? null,
        false
      );
    }

    fabButton?.setAttribute("aria-expanded", "true");

    animatePopoverEnter(
      popover,
      resumeState ?? { x: 0, y: 12, sx: 0.88, sy: 0.88, o: 0 },
      getPopoverOrigin()
    );
  };

  const togglePopover = () => {
    if (isPopoverOpen()) {
      closePopover();
    } else {
      openPopover();
    }
  };

  const measureVisibility = () => {
    sideTocHidden = sideToc?.offsetWidth === 0;
    fabHidden = fab ? fab.offsetWidth === 0 : false;
  };

  const resolveActiveHeadingId = (atBottom: boolean): string | null => {
    if (tocEntries.length === 0 || headings.length === 0) return activeId;
    if (atBottom) {
      return headings[headings.length - 1]?.id ?? null;
    }
    let current: HTMLElement | null = null;
    for (const heading of headings) {
      if (heading.getBoundingClientRect().top > READING_LINE) break;
      current = heading;
    }
    return current?.id ?? null;
  };

  const syncFabState = (ratio: number): void => {
    if (!fab || !fabProgress) return;
    fab.toggleAttribute("data-side-toc-hidden", sideTocHidden);
    if (fabHidden) closePopover({ immediate: true });
    const percent = ratio * 100;
    fabProgress.style.setProperty("--progress", `${percent}%`);
    fabProgress.value = percent;

    const isVisible = opensToc || ratio > 0.3;
    if (isVisible !== lastVisible) {
      fab.toggleAttribute("data-visible", isVisible);
      lastVisible = isVisible;
    }
  };

  const syncActiveTocLinks = (nextId: string | null): void => {
    if (nextId === activeId) return;
    activeId = nextId;
    const listsToCenter = new Set<HTMLElement>();
    for (const { link, id, list } of tocEntries) {
      const isActive = id === nextId;
      if (isActive) {
        link.setAttribute("aria-current", "true");
        if (list) listsToCenter.add(list);
      } else {
        link.removeAttribute("aria-current");
      }
    }
    for (const list of listsToCenter) {
      centerActiveTocItem(list, true);
    }
  };

  function updateAll(): void {
    frame = 0;

    // Batch layout reads before DOM writes to prevent forced reflows during scroll.
    const progress = readScrollProgress();
    const nextId = resolveActiveHeadingId(progress.atBottom);

    if (progressBar) {
      progressBar.style.setProperty("--progress", progress.ratio.toFixed(4));
      progressBar.toggleAttribute("data-active", progress.isActive);
      progressBar.toggleAttribute("data-complete", progress.isComplete);
    }
    syncFabState(progress.ratio);
    syncActiveTocLinks(nextId);
  }

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(updateAll);
  };

  const onFabClick = () => {
    if (opensToc) {
      togglePopover();
    } else {
      scrollToTop();
    }
  };

  let returnFlashTimer = 0;
  let returnFlashToken = 0;
  let activeReturnBadge: HTMLElement | null = null;
  let activeReturnLine: HTMLElement | null = null;

  const clearReturnFlash = () => {
    returnFlashToken += 1;
    if (returnFlashTimer) {
      window.clearTimeout(returnFlashTimer);
      returnFlashTimer = 0;
    }
    if (activeReturnBadge) {
      delete activeReturnBadge.dataset.returnFlash;
      activeReturnBadge = null;
    }
    if (activeReturnLine) {
      delete activeReturnLine.dataset.footnoteReturnFlash;
      activeReturnLine = null;
    }
  };

  const replayFootnoteAnimations = (
    root: HTMLElement | null,
    prefix: string
  ) => {
    for (const anim of root?.getAnimations?.({ subtree: true }) ?? []) {
      if (
        anim instanceof CSSAnimation &&
        anim.animationName.startsWith(prefix)
      ) {
        anim.currentTime = 0;
        anim.play();
      }
    }
  };

  const replayFootnoteAnimation = (link: HTMLAnchorElement) => {
    if (
      !link.hash ||
      link.hash !== window.location.hash ||
      prefersReducedMotion()
    ) {
      return;
    }
    const target = document.getElementById(decodeHash(link.hash));
    replayFootnoteAnimations(target, "footnote-target-");
  };

  const flashFootnoteReturnTarget = (link: HTMLAnchorElement) => {
    if (!link.hash || prefersReducedMotion()) return;
    const target = document.getElementById(decodeHash(link.hash));
    if (!target) return;

    const line = target.closest<HTMLElement>("p, li, blockquote");
    clearReturnFlash();
    invariant(
      activeReturnBadge === null && activeReturnLine === null,
      "Previous footnote return highlight must clear before activating next"
    );
    const token = returnFlashToken;

    // Force reflow so re-clicking the same backref restarts the CSS keyframe.
    void target.offsetWidth;
    target.dataset.returnFlash = "true";
    activeReturnBadge = target;
    if (line) {
      line.dataset.footnoteReturnFlash = "true";
      activeReturnLine = line;
    }
    ensures(
      target.dataset.returnFlash === "true",
      "Footnote return target badge must receive data-return-flash"
    );
    replayFootnoteAnimations(line ?? target, "footnote-ref-target-");

    const rawDuration = getComputedStyle(document.documentElement)
      .getPropertyValue("--duration-footnote-target")
      .trim();
    const parsedMs = Number.parseFloat(rawDuration);
    const durationMs =
      Number.isFinite(parsedMs) && parsedMs > 0 ? parsedMs + 80 : 3280;

    returnFlashTimer = window.setTimeout(() => {
      if (returnFlashToken !== token) return;
      clearReturnFlash();
    }, durationMs);
  };

  const onDocClick = (e: Event) => {
    if (!(e.target instanceof Element)) return;
    if (e.target.closest("[data-back-to-top]")) {
      scrollToTop();
      closePopover();
    } else if (e.target.closest(".toc-popover a")) {
      closePopover();
    } else {
      if (isPopoverOpen() && !e.target.closest("#toc-popover, #post-fab")) {
        closePopover();
      }
      const footnoteRef = e.target.closest<HTMLAnchorElement>(
        "a[data-footnote-ref]"
      );
      if (footnoteRef) {
        replayFootnoteAnimation(footnoteRef);
        return;
      }
      const footnoteBackref = e.target.closest<HTMLAnchorElement>(
        "a[data-footnote-backref]"
      );
      if (footnoteBackref) {
        flashFootnoteReturnTarget(footnoteBackref);
      }
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (
      e.key === "Escape" &&
      !e.defaultPrevented &&
      isPopoverOpen() &&
      !document.querySelector(
        '.lightbox-dialog[data-open="true"], .limit-overlay, m3e-menu:popover-open'
      )
    ) {
      closePopover({ restoreFocus: true });
    }
  };

  const onPopoverToggle = (e: Event) => {
    if ((e as ToggleEvent).newState === "open") return;
    if (popover) forceCloseOverlay(popover);
    if (opensToc) fabButton?.setAttribute("aria-expanded", "false");
  };

  const onResize = () => {
    measureVisibility();
    schedule();
  };

  const cleanupTocSwipe = popover
    ? bindSwipeToDismiss(popover, {
        onDismiss: () => closePopover(),
        preserveTransformOnDismiss: true,
        ignoreSelector: "a, button, m3e-button, m3e-icon-button",
        canStart: target => {
          const list = target.closest<HTMLElement>("nav > ol");
          return !list || list.scrollHeight <= list.clientHeight;
        },
      })
    : undefined;

  const cleanupScrollMetrics = subscribeScrollMetrics(schedule);

  const onVisibilityChange = () => {
    if (document.hidden) closePopover({ immediate: true });
  };

  fabButton?.addEventListener("click", onFabClick);
  document.addEventListener("click", onDocClick);
  document.addEventListener("keydown", onKeyDown);
  document.addEventListener("visibilitychange", onVisibilityChange);
  popover?.addEventListener("toggle", onPopoverToggle);
  window.addEventListener("resize", onResize, { passive: true });
  window.visualViewport?.addEventListener("resize", onResize, {
    passive: true,
  });
  schedule();

  cleanupPost = () => {
    clearReturnFlash();
    closePopover({ immediate: true });
    cleanupLightbox();
    cleanupTocSwipe?.();
    cleanupScrollMetrics();
    fabButton?.removeEventListener("click", onFabClick);
    document.removeEventListener("click", onDocClick);
    document.removeEventListener("keydown", onKeyDown);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    popover?.removeEventListener("toggle", onPopoverToggle);
    window.removeEventListener("resize", onResize);
    window.visualViewport?.removeEventListener("resize", onResize);
    cancelAnimationFrame(frame);
  };
}

document.addEventListener("astro:page-load", initPostPage);
document.addEventListener("astro:before-swap", () => cleanupPost?.());
