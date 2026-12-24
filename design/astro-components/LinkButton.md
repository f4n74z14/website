---
name: LinkButton
source: src/components/LinkButton.astro
import: "@/components/LinkButton.astro"
exports: [default]
variants:
  variant: [elevated, filled, tonal, outlined, text]
  size: [extra-small, small, medium, large, extra-large]
  shape: [rounded, square]
defaults:
  variant: tonal
  size: small
  shape: rounded
replaces: [button]
---

Anchor-capable wrapper over `<m3e-button>` providing pill (`calc(height / 2)`) or square geometry with MD3E spring states.
