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

function attachSkeleton(img: HTMLImageElement): void {
  if (img.parentElement?.classList.contains("image-skeleton-wrap")) return;

  const preview = img.dataset.skeletonPreview;
  const isError =
    preview === "error" || (img.complete && img.naturalWidth === 0);
  const isLoading = preview === "loading" || (!preview && !img.complete);
  if (!isError && !isLoading) return;

  const wrap = document.createElement("span");
  wrap.className = "image-skeleton-wrap";
  wrap.dataset.imageState = isError ? "error" : "loading";

  const attrW = Number(img.getAttribute("width"));
  const attrH = Number(img.getAttribute("height"));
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

  const alt = img.alt.trim();
  if (alt) {
    const caption = document.createElement("span");
    caption.className = "image-skeleton-alt";
    caption.textContent = alt;
    overlay.appendChild(caption);
  }

  img.parentNode?.insertBefore(wrap, img);
  wrap.append(img, overlay);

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
    wrap.parentNode?.insertBefore(img, wrap);
    wrap.remove();
  };

  const onLoad = () => {
    cancelDelay();
    wrap.dataset.imageState = "loaded";
    if (prefersReducedMotion()) {
      unwrap();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      unwrap();
    };
    const onImgTransitionEnd = (e: TransitionEvent) => {
      if (e.target === img && e.propertyName === "opacity") finish();
    };
    img.addEventListener("transitionend", onImgTransitionEnd, { once: true });
    window.setTimeout(finish, REVEAL_MS + 60);
  };

  const onError = () => {
    cancelDelay();
    wrap.dataset.imageState = "error";
    wrap.dataset.skeletonVisible = "true";
    const oldIcon = overlay.querySelector(".image-skeleton-icon");
    oldIcon?.replaceWith(createPlaceholderIcon(true));
  };

  img.addEventListener("load", onLoad, { once: true });
  img.addEventListener("error", onError, { once: true });
}

function initImageSkeletons(): void {
  for (const img of document.querySelectorAll<HTMLImageElement>(
    ".app-prose img"
  )) {
    attachSkeleton(img);
  }
}

document.addEventListener("astro:page-load", initImageSkeletons);
