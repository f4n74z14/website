---
name: Card
source: src/components/Card.astro
import: "@/components/Card.astro"
exports: [default]
variants:
  variant: [h2, h3]
defaults:
  variant: h2
replaces: [article]
---

Actionable Tier 1 (`surface-container-low`) post card using `<m3e-card variant="elevated">` with `16px` (`--md-sys-shape-corner-large`) corners, Tier 2 hover/pressed state, spring-animated circular arrow badge, and scroll-velocity `scaleY` rubber-banding on its settled `<li>` host.
