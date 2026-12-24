---
name: PostArticleShell
source: src/components/PostArticleShell.astro
import: "@/components/PostArticleShell.astro"
exports: [default]
---

Shared article layout shell uniting the headline, `Datetime`, `meta` slot, `PostToc`, prose container (`MdxContent`), divider, `BackToTopButton`, and `after` slot.

When hosted inside `PostLayout.astro`, it pairs with the GPU-composited (`scaleX` + `transform-origin`) top reading-progress bar (`#myBar`) synced to `window.visualViewport` (`<= 2px` completion), the fine-pointer WAAPI magnetic cursor pull on `BackToTopButton` (`#post-fab`), and the global velocity-gated WAAPI `#bottom-pulse` background wave.

