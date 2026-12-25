---
name: ParallaxImage
source: src/components/ParallaxImage.astro
import: "@/components/ParallaxImage.astro"
exports: [default]
variants:
  mode: [parallax, plain]
defaults:
  parallax: true
  strength: 0.024
  smoothing: 140
  zoom: auto
replaces: [img]
---

MDX/article media wrapper rendering `<img-auto-parallax>` with precomputed neural `src-depth` maps (`maskot.depth.png`, `tough-choice.depth.png`) and automatic plain `<Image>` fallback for animated sequences, skeleton previews, or reduced motion.
