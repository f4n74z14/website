---
name: Tooltip
source: src/components/Tooltip.astro
import: "@/components/Tooltip.astro"
exports: [default]
---

Keyboard-focusable `<abbr>` paired with `<m3e-rich-tooltip>` powered by `createTooltipGroupFsm()` (`CLOSED -> OPENING -> OPEN -> CLOSING -> CLOSED`) and the decoupled spatial/effects WAAPI FLIP handoff engine in `src/scripts/tooltips.ts` and `src/scripts/motion.ts`. Enforces the single-active-tooltip invariant, first-click close for hover-opened tooltips, and mid-exit re-hover reopen recovery.
