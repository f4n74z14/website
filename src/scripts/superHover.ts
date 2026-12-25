import { createSuperHover, type SuperHoverController } from "super-hover";
import { prefersReducedMotion } from "@/utils/client";
import {
  SUPER_HOVER_SELECTOR,
  resolveSuperHoverOptions,
} from "@/utils/superHoverConfig";

let controller: SuperHoverController | null = null;
let hoverMediaQuery: ReturnType<typeof window.matchMedia> | null = null;

function teardownSuperHover(): void {
  controller?.destroy();
  controller = null;
  delete document.documentElement.dataset.superHoverReady;
  for (const el of document.querySelectorAll("[data-super-hover-active]")) {
    el.removeAttribute("data-super-hover-active");
  }
}

function initSuperHover(): void {
  teardownSuperHover();

  hoverMediaQuery ??= window.matchMedia("(hover: hover)");
  const config = resolveSuperHoverOptions({
    hasHover: hoverMediaQuery.matches,
    prefersReducedMotion: prefersReducedMotion(),
  });
  if (!config.enabled) return;

  document.documentElement.dataset.superHoverReady = "true";
  controller = createSuperHover({
    selector: SUPER_HOVER_SELECTOR,
    pointerTypes: ["mouse", "pen"],
    sweptHitTest: config.sweptHitTest,
    disableWhilePointerDown: false,
  });
}

if (typeof window !== "undefined") {
  window
    .matchMedia("(hover: hover)")
    .addEventListener("change", () => initSuperHover());
  window
    .matchMedia("(prefers-reduced-motion: reduce)")
    .addEventListener("change", () => initSuperHover());
}

document.addEventListener("astro:page-load", initSuperHover);
document.addEventListener("astro:before-swap", teardownSuperHover);
