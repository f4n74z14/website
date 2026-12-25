export const SUPER_HOVER_SELECTORS = [
  "m3e-card.m3-card-host",
  "m3e-card.music-button",
  "m3e-assist-chip.tag-chip-m3e",
  "a.music-link",
  "[data-toc-nav] a",
  "abbr.custom-tooltip",
  "a[data-footnote-ref]",
  "a[data-footnote-backref]",
  "section[data-footnotes] > ol > li",
  '.callout[data-collapsible="true"] > .callout-title',
  "details:not(.callout) > summary",
  ".app-prose :is(h1, h2, h3, h4, h5, h6).group",
  ".app-prose a:not([data-footnote-ref]):not([data-footnote-backref]):not(.heading-link):not(.music-link):not(.music-button)",
  '.app-prose :is(img, img-auto-parallax)[role="button"]',
  ".m3-flow-step",
  ".m3-flow-cycle",
  ".m3-dialog-row",
  ".pagefind-ui__result",
  ".pagefind-ui__result-title a",
  ".pagefind-ui__button",
] as const;

export const SUPER_HOVER_SELECTOR = SUPER_HOVER_SELECTORS.join(", ");

export type SuperHoverCapability = {
  hasHover: boolean;
  prefersReducedMotion: boolean;
};

export function resolveSuperHoverOptions(cap: SuperHoverCapability): {
  enabled: boolean;
  sweptHitTest: boolean;
} {
  if (!cap.hasHover) {
    return { enabled: false, sweptHitTest: false };
  }
  return {
    enabled: true,
    sweptHitTest: !cap.prefersReducedMotion,
  };
}
