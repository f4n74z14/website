---
name: md3e-verify
description: Repository verification gate, architectural fitness checks, FSM/DbC contract review, and mutation/browser validation for tidal-trappist.
---

# MD3E Verification & Contract Checklist

Use this checklist before finishing any change to `tidal-trappist`.

## 1. Pre-Edit Contracts
- Read `AGENTS.md`, `DESIGN.md`, and relevant files in `design/astro-components/*.md`.
- Keep `src/constants/nord.ts` as the single JS/TS palette source and `src/styles/theme.css` as the single CSS token source.
- Use `npm` exclusively (never invoke `pnpm` or `bun`).

## 2. Stateful Logic & DbC
- Route overlay, playback, seekbar, lightbox, and streak transitions through pure FSMs in `src/utils/`:
  - `overlayFsm.ts` (`createOverlayFsm`, `createTooltipGroupFsm`, `createPressFsm`)
  - `musicPlayerFsm.ts` (`createPlaybackFsm`, `createSeekbarFsm`)
  - `lightboxFsm.ts` (`createLightboxFsm`)
  - `streakFsm.ts` (`createStreakFsm`)
- Guard every async callback, timer, `requestAnimationFrame`, and WAAPI `.finished` handler with monotonic generation tokens.
- Keep `requires` / `ensures` / `invariant` checks from `src/utils/contract.ts` strictly active in dev/test and absent from `dist/`.
- Cover new pure helpers and FSMs with `fast-check` property tests in `src/utils/*.test.ts`.

## 3. Verification Gate
Run the full gate (0 errors, 0 warnings):

```bash
npm run verify:all
```

Or run stages individually when iterating:
1. `npm run typecheck` (`astro check && tsc --noEmit`)
2. `npm run format:check` (run `npm run format` if needed)
3. `npm run lint:design` (`designspec`, `eslint`, `stylelint`, `jscpd`, `knip`)
4. `npm run lint:arch` (`depcruise src --config .dependency-cruiser.cjs`)
5. `npm test` (`tsx --test src/utils/*.test.ts`)
6. `npm run test:mutation` (`stryker run`, incremental cache in `.stryker-tmp/incremental.json`)
7. `npm run build` (confirm zero `DbC:` strings remain in `dist/`)
8. `npm run verify:ui` (live Chromium checks against `http://localhost:3000`)
