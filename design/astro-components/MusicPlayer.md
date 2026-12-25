---
name: MusicPlayer
source: src/components/MusicPlayer.astro
import: "@/components/MusicPlayer.astro"
exports: [default]
---

Persistent bottom audio dock (`16px` outer shell, `8px` padding, `8px` `shape="square"` play button locked via `--m3e-icon-button-small-shape-round` / `--m3e-icon-button-small-shape-pressed-morph`) with split-token `Cookie_8` WAAPI shape morphing + counter-rotated upright glyph wrapper, squeeze-group `.music-actions`, volume slider, and wavy `<m3e-seekbar>`.
