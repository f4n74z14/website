import {
  prefersReducedMotion,
  readCssDurationMs,
  readCssMotionVar,
  triggerHapticTick,
} from "@/utils/client";
import { runWaapi } from "@/scripts/motion";
import { createOverlayFsm, type OverlayFsm } from "@/utils/overlayFsm";

const activeAnimations = new WeakMap<HTMLDetailsElement, Animation[]>();
const detailsFsms = new WeakMap<HTMLDetailsElement, OverlayFsm>();

function syncDetailsFsmState(
  details: HTMLDetailsElement,
  fsm: OverlayFsm
): void {
  if (details.dataset.animating) return;
  const state = fsm.getState();
  if (details.open && state === "CLOSED") {
    fsm.transition("OPEN_START");
    fsm.transition("OPEN_COMMIT");
  } else if (!details.open && (state === "OPEN" || state === "OPENING")) {
    fsm.transition("FORCE_CLOSE");
  }
}

function getDetailsFsm(details: HTMLDetailsElement): OverlayFsm {
  let fsm = detailsFsms.get(details);
  if (!fsm) {
    fsm = createOverlayFsm("details");
    detailsFsms.set(details, fsm);
    syncDetailsFsmState(details, fsm);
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
  triggerHapticTick();
  const fsm = getDetailsFsm(details);
  syncDetailsFsmState(details, fsm);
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
  const contentNodes = getContentNodes(details, summary);
  const contentSnapshots = contentNodes.map(node => {
    const cs = getComputedStyle(node);
    const parsedOpacity = Number.parseFloat(cs.opacity);
    const liveOpacity = Number.isFinite(parsedOpacity)
      ? Math.max(0, Math.min(1, parsedOpacity))
      : opening
        ? 0
        : 1;
    const rawTransform = cs.transform;
    let liveY = 0;
    if (
      rawTransform &&
      rawTransform !== "none" &&
      rawTransform.startsWith("matrix(")
    ) {
      const parts = rawTransform.slice(7, -1).split(",");
      const ty = Number.parseFloat(parts[5] ?? "0");
      if (Number.isFinite(ty)) liveY = ty;
    }
    return { node, liveOpacity, liveY };
  });

  const startHeight = details.getBoundingClientRect().height;
  const wasAnimating = details.dataset.animating !== undefined;
  stopAnimations(details);

  details.style.overflow = "hidden";
  details.dataset.animating = opening ? "open" : "close";

  if (opening) {
    details.open = true;
  }

  const closedHeight = getClosedHeight(details, summary);
  const endHeight = opening ? details.scrollHeight : closedHeight;
  const fullSpan = Math.max(1, details.scrollHeight - closedHeight);
  const ratio = wasAnimating
    ? Math.max(0.35, Math.min(1, Math.abs(endHeight - startHeight) / fullSpan))
    : 1;
  const baseDuration = opening
    ? readCssDurationMs("--duration-details-open", 350, details)
    : readCssDurationMs("--duration-details-close", 220, details);
  const duration = Math.max(110, Math.round(baseDuration * ratio));
  const spatialEasing = opening
    ? readCssMotionVar("--spring-spatial-fast", details)
    : readCssMotionVar("--spring-sheet-close", details);
  const effectsEasing = opening
    ? readCssMotionVar("--spring-effects-fast", details)
    : readCssMotionVar("--ease-emphasized-accel", details);

  const heightAnim = runWaapi(
    details,
    { height: [`${startHeight}px`, `${endHeight}px`] },
    duration,
    { easing: spatialEasing, fill: "both" }
  );

  const contentAnims = contentSnapshots.flatMap(
    ({ node, liveOpacity, liveY }) => {
      const startOpacity = wasAnimating ? liveOpacity : opening ? 0 : 1;
      const endOpacity = opening ? 1 : 0;
      const startY = wasAnimating ? liveY : opening ? -6 : 0;
      const endY = opening ? 0 : -6;
      return [
        runWaapi(
          node,
          {
            transform: [
              `translate3d(0, ${startY.toFixed(2)}px, 0)`,
              `translate3d(0, ${endY}px, 0)`,
            ],
          },
          duration,
          { easing: spatialEasing, fill: "both" }
        ),
        runWaapi(node, { opacity: [startOpacity, endOpacity] }, duration, {
          easing: effectsEasing,
          fill: "both",
        }),
      ];
    }
  );

  const allAnims = [heightAnim, ...contentAnims].filter(
    (anim): anim is Animation => anim !== null
  );
  activeAnimations.set(details, allAnims);

  const finish = () => {
    if (!fsm.isCurrent(gen) || activeAnimations.get(details) !== allAnims)
      return;
    activeAnimations.delete(details);
    if (!opening) details.open = false;
    details.style.overflow = "";
    delete details.dataset.animating;
    for (const anim of allAnims) anim.cancel();
    fsm.transition(opening ? "OPEN_COMMIT" : "CLOSE_COMMIT", gen);
  };

  if (heightAnim) {
    heightAnim.onfinish = finish;
  } else {
    finish();
  }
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
