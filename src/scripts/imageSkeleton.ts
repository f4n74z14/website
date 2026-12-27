import { createSvgIcon, prefersReducedMotion } from "@/utils/client";

const SKELETON_DELAY_MS = 220;
const REVEAL_MS = 320;

const ERROR_ICON_PATHS = [
  "M15 8h.01",
  "M12 20h-5a3 3 0 0 1 -3 -3v-10a3 3 0 0 1 3 -3h10a3 3 0 0 1 3 3v5",
  "M4 16l4 -4c.928 -.893 2.072 -.893 3 0l2 2",
  "M16 16l4 4",
  "M20 16l-4 4",
];

const PLACEHOLDER_ICON_PATHS = [
  "M15 8h.01",
  "M3 6a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-12z",
  "M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5",
  "M14 14l1 -1c.928 -.893 2.072 -.893 3 0l3 3",
];

function createPlaceholderIcon(isError: boolean): SVGSVGElement {
  return createSvgIcon(isError ? ERROR_ICON_PATHS : PLACEHOLDER_ICON_PATHS, {
    size: 24,
    strokeWidth: 1.7,
    className: "image-skeleton-icon",
  });
}

type ParallaxMediaElement = HTMLElement & {
  complete?: boolean;
  naturalWidth?: number;
};

type MediaElement = HTMLImageElement | ParallaxMediaElement;

function resolveMediaStatus(
  media: MediaElement,
  poster: HTMLImageElement | null
): { isLoaded: boolean; isError: boolean } {
  if (media instanceof HTMLImageElement) {
    return {
      isLoaded: media.complete && media.naturalWidth > 0,
      isError: media.complete && media.naturalWidth === 0,
    };
  }
  if (typeof media.complete === "boolean") {
    const natWidth = media.naturalWidth ?? 0;
    return {
      isLoaded: media.complete && natWidth > 0,
      isError: media.complete && natWidth === 0,
    };
  }
  if (poster) {
    return {
      isLoaded: poster.complete && poster.naturalWidth > 0,
      isError: poster.complete && poster.naturalWidth === 0,
    };
  }
  return { isLoaded: false, isError: false };
}

function moveNodeBefore(
  parent: ParentNode,
  node: Element,
  referenceNode: Node | null
): void {
  const movable = parent as ParentNode & {
    moveBefore?: (movedNode: Node, ref: Node | null) => void;
  };
  if (typeof movable.moveBefore === "function") {
    try {
      movable.moveBefore(node, referenceNode);
      return;
    } catch {
      // Fallback to insertBefore if moveBefore rejects cross-root or detached nodes.
    }
  }
  parent.insertBefore(node, referenceNode);
}

function attachSkeleton(media: MediaElement): void {
  if (media.parentElement?.classList.contains("image-skeleton-wrap")) return;

  const poster =
    media instanceof HTMLImageElement
      ? null
      : media.querySelector<HTMLImageElement>("img[data-parallax-poster]");
  const preview = media.dataset.skeletonPreview;
  const status = resolveMediaStatus(media, poster);
  const isError = preview === "error" || (!preview && status.isError);
  const isLoading = preview === "loading" || (!preview && !status.isLoaded);
  if (!isError && !isLoading) return;

  const wrap = document.createElement("span");
  wrap.className = "image-skeleton-wrap";
  wrap.dataset.imageState = isError ? "error" : "loading";

  const attrW = Number(media.getAttribute("width"));
  const attrH = Number(media.getAttribute("height"));
  if (attrW > 0 && attrH > 0) {
    wrap.style.width = `${attrW}px`;
    wrap.style.maxWidth = "100%";
    wrap.style.aspectRatio = `${attrW} / ${attrH}`;
  } else {
    wrap.style.width = "100%";
    wrap.style.minHeight = "10rem";
  }

  const overlay = document.createElement("span");
  overlay.className = "image-skeleton-overlay";
  overlay.setAttribute("aria-hidden", "true");
  overlay.appendChild(createPlaceholderIcon(isError));

  const alt = (media.getAttribute("alt") ?? "").trim();
  if (alt) {
    const caption = document.createElement("span");
    caption.className = "image-skeleton-alt";
    caption.textContent = alt;
    overlay.appendChild(caption);
  }

  const parent = media.parentNode;
  if (!parent) return;
  parent.insertBefore(wrap, media);
  moveNodeBefore(wrap, media, null);
  wrap.appendChild(overlay);

  let delayTimer = 0;
  const revealSkeleton = () => {
    delayTimer = 0;
    if (wrap.isConnected && wrap.dataset.imageState !== "loaded") {
      wrap.dataset.skeletonVisible = "true";
    }
  };

  if (isError) {
    wrap.dataset.skeletonVisible = "true";
  } else {
    delayTimer = window.setTimeout(revealSkeleton, SKELETON_DELAY_MS);
  }

  if (preview) return;

  const cancelDelay = () => {
    if (!delayTimer) return;
    window.clearTimeout(delayTimer);
    delayTimer = 0;
  };

  const unwrap = () => {
    if (!wrap.isConnected) return;
    if (wrap.parentNode) {
      moveNodeBefore(wrap.parentNode, media, wrap);
    }
    wrap.remove();
  };

  let settled = false;
  const cleanupListeners = () => {
    media.removeEventListener("load", onLoad);
    media.removeEventListener("error", onError);
    poster?.removeEventListener("load", onLoad);
    poster?.removeEventListener("error", onError);
  };

  const onLoad = () => {
    if (settled) return;
    settled = true;
    cleanupListeners();
    cancelDelay();
    wrap.dataset.imageState = "loaded";
    if (prefersReducedMotion()) {
      unwrap();
      return;
    }
    let done = false;
    let fallbackTimer = 0;
    const onMediaTransitionEnd = (e: Event) => {
      if (
        e.target === media &&
        "propertyName" in e &&
        e.propertyName === "opacity"
      ) {
        finish();
      }
    };
    const finish = () => {
      if (done) return;
      done = true;
      media.removeEventListener("transitionend", onMediaTransitionEnd);
      if (fallbackTimer) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = 0;
      }
      unwrap();
    };
    media.addEventListener("transitionend", onMediaTransitionEnd);
    fallbackTimer = window.setTimeout(finish, REVEAL_MS + 60);
  };

  const onError = () => {
    if (settled) return;
    settled = true;
    cleanupListeners();
    cancelDelay();
    wrap.dataset.imageState = "error";
    wrap.dataset.skeletonVisible = "true";
    const oldIcon = overlay.querySelector(".image-skeleton-icon");
    oldIcon?.replaceWith(createPlaceholderIcon(true));
  };

  media.addEventListener("load", onLoad);
  media.addEventListener("error", onError);
  poster?.addEventListener("load", onLoad);
  poster?.addEventListener("error", onError);

  if (
    !(media instanceof HTMLImageElement) &&
    typeof media.complete !== "boolean"
  ) {
    void customElements.whenDefined("img-auto-parallax").then(() => {
      if (settled) return;
      const upgraded = resolveMediaStatus(media, poster);
      if (upgraded.isLoaded) onLoad();
      else if (upgraded.isError) onError();
    });
  }
}

function initImageSkeletons(): void {
  for (const media of document.querySelectorAll<MediaElement>(
    ".app-prose :is(img:not([data-parallax-poster]), img-auto-parallax)"
  )) {
    attachSkeleton(media);
  }
}

if (document.readyState !== "loading") {
  initImageSkeletons();
}

document.addEventListener("astro:page-load", initImageSkeletons);
