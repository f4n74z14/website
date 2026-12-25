---
name: Tag
source: src/components/Tag.astro
import: "@/components/Tag.astro"
exports: [default]
variants:
  size: [sm, lg]
defaults:
  size: lg
---

Elevated `<m3e-assist-chip>` linking to the localized tag archive. Uses medium (`12px`) container shape, MD3E elevation levels 1–2, and connected horizontal neighbor squeeze repulsion inside `<m3e-chip-set>`.
