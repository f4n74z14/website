---
name: MusicButton
source: src/components/MusicButton.astro
import: "@/components/MusicButton.astro"
exports: [default]
---

Inline Audius track trigger built on `<m3e-card>` with concentric radii (`16px` outer shell, `4px` padding, `12px` `.music-button-orb` via `calc()`), inner `.music-orb-shape` GPU `Cookie_8` shape morphing + rotation when playing (keeping glyphs upright), Tier 2 hover/pressed states, and split cold-load entrance choreography.
