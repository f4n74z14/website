import {
  EASE_DRAWER,
  prefersReducedMotion,
  readCssDurationMs,
  readCssMotionVar,
  triggerHapticTick,
} from "@/utils/client";
import { createOverlayFsm, type OverlayFsm } from "@/utils/overlayFsm";

const activeAnimations = new WeakMap<HTMLDetailsElement, Animation[]>();
const detailsFsms = new WeakMap<HTMLDetailsElement, OverlayFsm>();

function getDetailsFsm(details: HTMLDetailsElement): OverlayFsm {
  let fsm = detailsFsms.get(details);
  if (!fsm) {
    fsm = createOverlayFsm("details");
    detailsFsms.set(details, fsm);
  }
  return fsm;
}

function stopAnimations(details: HTMLDetailsElement): void {
  const existing = activeAnimations.get(details);
  if (!existing) return;
  for (const anim of existing) anim.cancel();
  activeAnimations.delete(details);
}

function getClosedHeight(
  details: HTMLDetailsElement,
  summary: HTMLElement
): number {
  const style = getComputedStyle(details);
  const verticalChrome =
    parseFloat(style.paddingTop) +
    parseFloat(style.paddingBottom) +
    parseFloat(style.borderTopWidth) +
    parseFloat(style.borderBottomWidth);
  return Math.ceil(summary.getBoundingClientRect().height + verticalChrome);
}

function getContentNodes(
  details: HTMLDetailsElement,
  summary: HTMLElement
): HTMLElement[] {
  return Array.from(details.children).filter(
    (el): el is HTMLElement => el !== summary && el instanceof HTMLElement
  );
}

function toggleDetails(
  details: HTMLDetailsElement,
  summary: HTMLElement
): void {
  triggerHapticTick(8);
  const fsm = getDetailsFsm(details);
  const opening =
    !details.open || fsm.isClosing() || details.dataset.animating === "close";
  const tx = fsm.transition(
    opening
      ? fsm.isClosing()
        ? "REOPEN_FROM_CLOSING"
        : "OPEN_START"
      : "CLOSE_START"
  );
  const gen = tx.generation;
  const startHeight = details.getBoundingClientRect().height;
  stopAnimations(details);

  details.style.overflow = "hidden";
  details.dataset.animating = opening ? "open" : "close";

  if (opening) {
    details.open = true;
  }

  const endHeight = opening
    ? details.scrollHeight
    : getClosedHeight(details, summary);
  const duration = opening
    ? readCssDurationMs("--duration-details-open", 350, details)
    : readCssDurationMs("--duration-details-close", 220, details);
  const easing = opening
    ? readCssMotionVar("--spring-spatial-fast", EASE_DRAWER, details)
    : readCssMotionVar("--spring-sheet-close", EASE_DRAWER, details);
  const contentEasing = opening
    ? easing
    : readCssMotionVar("--ease-emphasized-accel", EASE_DRAWER, details);
  const contentNodes = getContentNodes(details, summary);

  const heightAnim = details.animate(
    { height: [`${startHeight}px`, `${endHeight}px`] },
    { duration, easing, fill: "both" }
  );

  const contentAnims = contentNodes.map(node =>
    node.animate(
      opening
        ? {
            opacity: [0, 1],
            transform: ["translateY(-6px)", "translateY(0)"],
          }
        : {
            opacity: [parseFloat(getComputedStyle(node).opacity) || 1, 0],
            transform: ["translateY(0)", "translateY(-6px)"],
          },
      { duration, easing: contentEasing, fill: "both" }
    )
  );

  const allAnims = [heightAnim, ...contentAnims];
  activeAnimations.set(details, allAnims);

  heightAnim.onfinish = () => {
    if (!fsm.isCurrent(gen) || activeAnimations.get(details) !== allAnims)
      return;
    activeAnimations.delete(details);
    if (!opening) details.open = false;
    details.style.overflow = "";
    delete details.dataset.animating;
    for (const anim of allAnims) anim.cancel();
    fsm.transition(opening ? "OPEN_COMMIT" : "CLOSE_COMMIT", gen);
  };
}

function onDocumentClick(e: MouseEvent): void {
  if (prefersReducedMotion()) return;
  if (!(e.target instanceof Element)) return;
  if (e.target.closest("a")) return;

  const summary = e.target.closest("summary");
  if (!summary) return;

  const details = summary.parentElement;
  if (!(details instanceof HTMLDetailsElement)) return;

  e.preventDefault();
  toggleDetails(details, summary);
}

document.addEventListener("click", onDocumentClick);
document.addEventListener("astro:before-swap", () => {
  for (const details of document.querySelectorAll("details[data-animating]")) {
    const el = details as HTMLDetailsElement;
    stopAnimations(el);
    detailsFsms.get(el)?.transition("FORCE_CLOSE");
    el.style.overflow = "";
    delete el.dataset.animating;
  }
});
