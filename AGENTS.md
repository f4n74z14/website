# Agent Instructions (`tidal-trappist`)

## Source-of-Truth Hierarchy

Resolve conflicts strictly in this order:
1. Active task specification (explicit user requirements)
2. `AGENTS.md` (this file — repository engineering & verification rules)
3. `DESIGN.md`, `design/rules.md`, `design/tokens.json`, `design/astro-components/*.md`, and `.dependency-cruiser.cjs`
4. Existing implementation code

## Stack & Package Manager

- **Framework:** Astro + Tailwind CSS v4 + `@m3e/web` (Material Design 3 Expressive) + Nord palette
- **Package manager:** `npm` exclusively (keep `package-lock.json`; never add `pnpm`/`bun` lockfiles or scripts)
- **Theme & tokens:** `src/styles/theme.css` (CSS custom properties) and `src/constants/nord.ts` (single JS/TS source of truth for Nord hex values)

<!-- designspec:start -->
## Design system

This project's design system is defined in `design/` and enforced by `designspec`, `stylelint`, `eslint`, and `verify:ui`.
Before writing or changing UI:

1. Read `DESIGN.md`, `design/astro-components/*.md`, `design/tokens.json`, and `design/rules.md`.
2. Reuse components from `src/components/` and native `@m3e/web` custom elements (`<m3e-*>`); customize them via `--m3e-*` custom properties.
3. Never hardcode colors, raw Tailwind palette colors, arbitrary values, or magic radii/durations. Use `--md-sys-*`, `--duration-*`, `--spring-*`, and token utilities.
4. Keep the 3-tier surface hierarchy (`surface` -> `surface-container-low` -> `surface-container-high`) and concentric radius geometry (`|R_inner - max(0, R_outer - padding)| <= 0.5px`).
5. Run `npm run lint:design` before finishing UI changes.
<!-- designspec:end -->

## Architecture, Motion & Verification Contracts

- **Purity boundaries (`.dependency-cruiser.cjs`):** Pure modules under `src/utils/` (except `client.ts`, `motion.ts`, and `audius.ts` as scoped) must not import Astro runtime, DOM globals, `src/scripts/`, `src/components/`, or `src/layouts/`.
- **Formal FSMs & DbC:** Stateful interactive controllers (`tooltips.ts`, `menus.ts`, `post.ts`, `details.ts`, `musicPlayer.ts`, `lightbox.ts`, `limitEasterEgg.ts`) must delegate transitions to pure FSMs (`overlayFsm.ts`, `musicPlayerFsm.ts`, `lightboxFsm.ts`, `streakFsm.ts`) with monotonic generation tokens and `src/utils/contract.ts` (`requires` / `ensures` / `invariant`, stripped from production `dist/`).
- **120Hz GPU Motion:** Drive interactive springs through `src/scripts/motion.ts` (`spatial*` for geometry, critically damped `effects*` for opacity/tonal shifts), honor `@media (prefers-reduced-motion: reduce)`, and avoid layout-thrashing loops or conflicting CSS transitions.
- **Definition of Done:** Changes must pass the full verification gate:

```bash
npm run verify:all
```

This executes `typecheck`, `format:check`, `lint:design` (`designspec`, `eslint`, `stylelint`, `jscpd`, `knip`), `lint:arch` (`dependency-cruiser`), `test` (`node:test` + `fast-check`), `test:mutation` (`stryker`, incremental), `build`, and `verify:ui` (headless Playwright checks).

Project-specific verification workflow lives in `.claude/skills/md3e-verify/SKILL.md` (symlinked at `.agents/skills`).
