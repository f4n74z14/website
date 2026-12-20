import { prefersReducedMotion, readDatasetJson } from "@/utils/client";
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

function addHeadingLinks(article: HTMLElement, linkTemplate: string): void {
  for (const heading of article.querySelectorAll<HTMLElement>(
    "h2, h3, h4, h5, h6"
  )) {
    if (!heading.id || heading.querySelector(".heading-link")) continue;
    heading.classList.add("group");

    const link = document.createElement("a");
    link.className =
      "heading-link ms-2 inline-block no-underline opacity-75 md:opacity-0 md:-translate-x-1 md:group-hover:opacity-100 md:group-hover:translate-x-0 md:focus-visible:opacity-100 md:focus-visible:translate-x-0 transition-[opacity,transform,color] duration-150 ease-(--ease-out-expo) motion-reduce:transition-none motion-reduce:translate-x-0";
    link.href = `#${encodeURIComponent(heading.id)}`;
    link.setAttribute(
      "aria-label",
      linkTemplate.replace("{{title}}", () => heading.textContent.trim())
    );

    const span = document.createElement("span");
    span.ariaHidden = "true";
    span.textContent = "#";
    link.appendChild(span);
    heading.appendChild(link);
  }
}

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
  addHeadingLinks(article, strings.linkToSection);
  const cleanupLightbox = initLightbox(article, strings);

  const root = document.documentElement;
  const progressBar = document.getElementById("myBar");
  const fab = document.getElementById("post-fab");
  const fabButton = fab?.querySelector<HTMLButtonElement>("button") ?? null;
  const fabProgress =
    fab?.querySelector<HTMLElement>(".post-fab-progress") ?? null;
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

  const closePopover = () => {
    if (popover?.hidePopover && popover.matches(":popover-open")) {
      popover.hidePopover();
    }
  };

  const measureVisibility = () => {
    sideTocHidden = sideToc?.offsetWidth === 0;
    fabHidden = fab ? fab.offsetWidth === 0 : false;
  };

  function updateAll(): void {
    frame = 0;

    // Batch layout reads before DOM writes to prevent forced reflows during scroll.
    const { scrollHeight, clientHeight, scrollTop } = root;
    const scrollTotal = scrollHeight - clientHeight;
    const ratio =
      scrollTotal > 0 ? Math.min(1, Math.max(0, scrollTop / scrollTotal)) : 0;

    let nextId: string | null = activeId;
    if (tocEntries.length > 0 && headings.length > 0) {
      if (scrollTop + window.innerHeight >= scrollHeight - 2) {
        nextId = headings[headings.length - 1]?.id ?? null;
      } else {
        let current: HTMLElement | null = null;
        for (const heading of headings) {
          if (heading.getBoundingClientRect().top > READING_LINE) break;
          current = heading;
        }
        nextId = current?.id ?? null;
      }
    }

    if (progressBar) {
      progressBar.style.transform = `scaleX(${ratio})`;
    }

    if (fab && fabProgress) {
      fab.toggleAttribute("data-side-toc-hidden", sideTocHidden);
      if (fabHidden) closePopover();
      fabProgress.style.setProperty("--progress", `${ratio * 100}%`);

      const isVisible = opensToc || ratio > 0.3;
      if (isVisible !== lastVisible) {
        fab.toggleAttribute("data-visible", isVisible);
        lastVisible = isVisible;
      }
    }

    if (nextId !== activeId) {
      activeId = nextId;
      const listsToCenter = new Set<HTMLElement>();
      for (const { link, id, list } of tocEntries) {
        if (id === nextId) {
          link.setAttribute("aria-current", "true");
          if (list) listsToCenter.add(list);
        } else {
          link.removeAttribute("aria-current");
        }
      }
      for (const list of listsToCenter) {
        centerActiveTocItem(list, true);
      }
    }
  }

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(updateAll);
  };

  const onFabClick = () => {
    if (!opensToc) scrollToTop();
  };

  const onDocClick = (e: Event) => {
    if (!(e.target instanceof Element)) return;
    if (e.target.closest("[data-back-to-top]")) {
      scrollToTop();
      closePopover();
    } else if (e.target.closest(".toc-popover a")) {
      closePopover();
    } else {
      const footnoteRef = e.target.closest<HTMLAnchorElement>(
        "a[data-footnote-ref]"
      );
      if (
        footnoteRef &&
        footnoteRef.hash &&
        footnoteRef.hash === window.location.hash &&
        !prefersReducedMotion()
      ) {
        const target = document.getElementById(decodeHash(footnoteRef.hash));
        if (target?.getAnimations) {
          for (const anim of target.getAnimations({ subtree: true })) {
            if (
              anim instanceof CSSAnimation &&
              anim.animationName.startsWith("footnote-target-")
            ) {
              anim.currentTime = 0;
              anim.play();
            }
          }
        }
      }
    }
  };

  const onPopoverToggle = (e: Event) => {
    if ((e as ToggleEvent).newState !== "open") return;
    centerActiveTocItem(
      popover?.querySelector<HTMLElement>("nav > ol") ?? null,
      false
    );
  };

  const onResize = () => {
    measureVisibility();
    schedule();
  };

  fabButton?.addEventListener("click", onFabClick);
  document.addEventListener("click", onDocClick);
  popover?.addEventListener("toggle", onPopoverToggle);
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", onResize, { passive: true });
  schedule();

  cleanupPost = () => {
    cleanupLightbox();
    fabButton?.removeEventListener("click", onFabClick);
    document.removeEventListener("click", onDocClick);
    popover?.removeEventListener("toggle", onPopoverToggle);
    window.removeEventListener("scroll", schedule);
    window.removeEventListener("resize", onResize);
    cancelAnimationFrame(frame);
  };
}

document.addEventListener("astro:page-load", initPostPage);
document.addEventListener("astro:before-swap", () => cleanupPost?.());
