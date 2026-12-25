import { prefersReducedMotion } from "@/utils/client";

type ParallaxElementNode = HTMLElement & {
  disabled: boolean;
};

let definePromise: Promise<unknown> | null = null;
let initSeq = 0;

function syncReducedMotionState(): void {
  const reduced = prefersReducedMotion();
  for (const el of document.querySelectorAll<ParallaxElementNode>(
    "img-auto-parallax"
  )) {
    el.disabled = reduced;
    if (reduced) {
      el.setAttribute("disabled", "");
    } else {
      el.removeAttribute("disabled");
    }
  }
}

async function initParallaxImages(): Promise<void> {
  const elements = document.querySelectorAll<ParallaxElementNode>(
    "img-auto-parallax"
  );
  if (elements.length === 0) return;

  const seq = ++initSeq;
  syncReducedMotionState();

  definePromise ??= import("img-auto-parallax/define");
  await definePromise;
  if (seq !== initSeq) return;
  syncReducedMotionState();
}

if (typeof window !== "undefined") {
  window
    .matchMedia("(prefers-reduced-motion: reduce)")
    .addEventListener("change", syncReducedMotionState);
}

document.addEventListener("astro:page-load", () => {
  void initParallaxImages();
});
