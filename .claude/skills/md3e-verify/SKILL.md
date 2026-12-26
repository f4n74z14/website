---
name: md3e-verify
description: Repository verification gate, architectural fitness checks, FSM/DbC contract review, and mutation/browser validation for tidal-trappist.
---

# MD3E Verification & Contract Checklist

Use this checklist before finishing any change to `tidal-trappist`.

## 1. Pre-Edit Contracts
- Read `AGENTS.md`, `DESIGN.md`, and relevant files in `design/astro-components/*.md`.
- Keep `src/constants/nord.ts` as the single JS/TS palette source and `src/styles/theme.css` as the single CSS token source.
- Keep all SVGs in separate files (`src/assets/icons/*.svg`) and import them as components/assets instead of inlining `<svg>` tags or inline SVG `style="..."` attributes inside `.astro` files.
- Never use arbitrary Tailwind bracket values (`-[#...]`, `-[13px]`) or static inline `style="..."` attributes; use `--md-sys-*` tokens and scale utilities (`text-label-small`, `rounded-(--md-sys-shape-corner-*)`).
- Route all popover calls (`.showPopover()`/`.hidePopover()`/`.togglePopover()`) through `src/scripts/menus.ts` and all WAAPI `.animate()` calls through `src/scripts/motion.ts`.
- Use `bun` (`bun run`, `bun --bun`, `bun test`) with `bun.lock`. Always invoke `ast-grep` explicitly (never `sg`).

## 2. Stateful Logic, Branded Types & DbC
- Route overlay, playback, seekbar, lightbox, and streak transitions through pure FSMs in `src/utils/`:
  - `overlayFsm.ts` (`createOverlayFsm`, `createTooltipGroupFsm`, `createPressFsm`)
  - `musicPlayerFsm.ts` (`createPlaybackFsm`, `createSeekbarFsm`)
  - `lightboxFsm.ts` (`createLightboxFsm`)
  - `streakFsm.ts` (`createStreakFsm`)
- Guard every async callback, timer, `requestAnimationFrame`, and WAAPI `.finished` handler with monotonic generation tokens.
- Keep `requires` / `ensures` / `invariant` checks from `src/utils/contract.ts` strictly active in dev/test and absent from `dist/`.
- Use branded domain types (`src/utils/branded.ts`: `Pixels`, `Milliseconds`, `NormalizedProgress`, `ClampedScale`, `ScrollVelocity`) for pure math outputs and validated boundaries.
- Never call `Date.now()`, `performance.now()`, `Math.random()`, `setTimeout`, or `setInterval` inside pure `src/utils/**` modules; inject clock/seed instead.
- Cover new pure helpers and FSMs with `fast-check` property tests, `createVirtualClock`/`createSeededPrng` DST schedules, and `formatFsmTrace` execution trace snapshots (`src/utils/simulation.ts`).

## 3. Verification Gate
Run the full gate (0 errors, 0 warnings):

```bash
bun run verify:all
```

Or run stages individually when iterating:
1. `bun run typecheck` (`astro check && tsc --noEmit`).
2. `bun run format:check` (run `bun run format` if needed).
3. `bun run lint:design` (`designspec`, `eslint`, `stylelint`, `jscpd`, `knip` in parallel).
4. `bun run lint:arch` (`depcruise src --config .dependency-cruiser.cjs`).
5. `bun run lint:ast` (`ast-grep scan && bun scripts/check-astro-guardrails.mjs`).
6. `bun run lint:tsuka` (`tsuka check` whole-program cross-file analysis via `tsuka.toml`).
7. `bun test src/utils` (`bun test` across `src/utils/*.test.ts`).
8. `bun run test:mutation` (`stryker run`, incremental cache in `.stryker-tmp/incremental.json`).
9. `bun run build` (`bun --bun ./node_modules/.bin/astro build`, `pagefind`, `bun copy-pagefind.mjs`; confirm zero `DbC:` strings remain in `dist/` and SVG IDs used by scripts are preserved).
10. `bun run verify:ui` (live Chromium checks against `http://localhost:3000`).
