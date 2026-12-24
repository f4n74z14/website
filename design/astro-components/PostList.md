---
name: PostList
source: src/components/PostList.astro
import: "@/components/PostList.astro"
exports: [default]
variants:
  variant: [h2, h3]
defaults:
  variant: h2
---

Unified `<ul>` post card list shared across home, posts, tags, and archives pages. Supports `startIndex` for continuous stagger choreography.
