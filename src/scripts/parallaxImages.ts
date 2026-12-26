import { prefersReducedMotion } from "@/utils/client";

type ParallaxElementNode = HTMLElement & {
  disabled: boolean;
};

let definePromise: Promise<unknown> | null = null;
let initSeq = 0;

function syncReducedMotionState(reduced = prefersReducedMotion()): void {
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
  const elements =
    document.querySelectorAll<ParallaxElementNode>("img-auto-parallax");
  if (elements.length === 0) return;

  const seq = ++initSeq;
  syncReducedMotionState();

  definePromise ??= import("img-auto-parallax/define");
  await definePromise;
  if (seq !== initSeq) return;
  syncReducedMotionState();
}

const reducedMotionQuery =
  typeof window !== "undefined"
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

reducedMotionQuery?.addEventListener("change", e => {
  syncReducedMotionState(e.matches);
});

if (document.readyState !== "loading") {
  void initParallaxImages();
}

document.addEventListener("astro:page-load", () => {
  void initParallaxImages();
});
