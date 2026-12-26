# Agent Instructions (`tidal-trappist`)

## Source-of-Truth Hierarchy

Resolve conflicts strictly in this order:
1. Active task specification (explicit user requirements)
2. `AGENTS.md` (this file — repository engineering & verification rules)
3. `DESIGN.md`, `design/rules.md`, `design/tokens.json`, `design/astro-components/*.md`, and `.dependency-cruiser.cjs`
4. Existing implementation code

## Stack & Package Manager

- **Framework:** Astro + Tailwind CSS v4 + `@m3e/web` (Material Design 3 Expressive) + Nord palette
- **Package manager & runtime:** `bun` (keep `bun.lock` synchronized; use `bun --bun` for Astro builds/dev and `bun run` for scripts; never add `pnpm`/`yarn` lockfiles)
- **Theme & tokens:** `src/styles/theme.css` (CSS custom properties) and `src/constants/nord.ts` (single JS/TS source of truth for Nord hex values)

<!-- designspec:start -->
## Design system

This project's design system is defined in `design/` and enforced by `designspec`, `stylelint`, `eslint`, and `verify:ui`.
Before writing or changing UI:

1. Read `DESIGN.md`, `design/astro-components/*.md`, `design/tokens.json`, and `design/rules.md`.
2. Reuse components from `src/components/` and native `@m3e/web` custom elements (`<m3e-*>`); customize them via `--m3e-*` custom properties.
3. Never hardcode colors, raw Tailwind palette colors, arbitrary values, or magic radii/durations. Use `--md-sys-*`, `--duration-*`, `--spring-*`, and token utilities.
4. Keep the 3-tier surface hierarchy (`surface` -> `surface-container-low` -> `surface-container-high`) and concentric radius geometry (`|R_inner - max(0, R_outer - padding)| <= 0.5px`).
5. Run `bun run lint:design` before finishing UI changes.
<!-- designspec:end -->

## Architecture, Motion & Verification Contracts

- **Separate SVG Assets:** Keep all SVGs in separate files (e.g., `src/assets/icons/*.svg`) and import them as Astro components or assets rather than embedding inline `<svg>` markup or inline `style="..."` SVG attributes inside `.astro` pages or components. Exceptions are strictly limited to existing legacy allowlisted components tracked in `scripts/check-astro-guardrails.mjs`.
- **Structural AST Guardrails (`lint:ast`):** `@ast-grep/cli` (`sgconfig.yml`, `rules/*.yml`) and `scripts/check-astro-guardrails.mjs` ban non-deterministic calls (`Date.now`, `performance.now`, `Math.random`, `setTimeout`, `setInterval`) in pure `src/utils/**`, direct `.showPopover()`/`.hidePopover()`/`.togglePopover()` outside `src/scripts/menus.ts`, direct `.animate()` outside `src/scripts/motion.ts`, arbitrary Tailwind bracket values (`-[#...]`, `-[13px]`), static inline `style="..."` in `.astro` templates, and new inline `<svg>` tags. Always invoke `ast-grep` explicitly (never `sg`, which is Linux `setgroups`).
- **Purity boundaries (`.dependency-cruiser.cjs`):** Pure modules under `src/utils/` (except `client.ts`, `motion.ts`, and `audius.ts` as scoped) must not import Astro runtime, DOM globals, `src/scripts/`, `src/components/`, or `src/layouts/`.
- **Branded Domain Types (`src/utils/branded.ts`):** Prefer zero-runtime-cost branded types (`Pixels`, `Milliseconds`, `NormalizedProgress`, `ClampedScale`, `ScrollVelocity`) with `contract.ts`-backed smart constructors at pure domain boundaries.
- **Formal FSMs, DST & DbC:** Stateful interactive controllers (`tooltips.ts`, `menus.ts`, `post.ts`, `details.ts`, `musicPlayer.ts`, `lightbox.ts`, `limitEasterEgg.ts`) must delegate transitions to pure FSMs (`overlayFsm.ts`, `musicPlayerFsm.ts`, `lightboxFsm.ts`, `streakFsm.ts`) with monotonic generation tokens and `src/utils/contract.ts` (`requires` / `ensures` / `invariant`, stripped from production `dist/`). Use `src/utils/simulation.ts` (`createVirtualClock`, `createSeededPrng`, `formatFsmTrace`) for deterministic boundary-frame schedules and FSM execution trace snapshots.
- **120Hz GPU Motion:** Drive interactive springs through `src/scripts/motion.ts` (`spatial*` for geometry, critically damped `effects*` for opacity/tonal shifts), honor `@media (prefers-reduced-motion: reduce)`, and avoid layout-thrashing loops or conflicting CSS transitions.
- **Definition of Done:** Changes must pass the full verification gate:

```bash
bun run verify:all
```

This executes `typecheck`, `format:check`, parallel `lint:design` (`designspec`, `eslint`, `stylelint`, `jscpd`, `knip`), `lint:arch` (`dependency-cruiser`), `lint:ast` (`ast-grep` + `check-astro-guardrails.mjs`), `lint:tsuka` (`@pfaulabs/tsuka` whole-program linter configured via `tsuka.toml`), `test` (`bun test` + `fast-check` + DST/trace snapshots), `test:mutation` (`stryker`, incremental across pure FSMs with `BlockStatement` enabled), `build` (`bun --bun astro build`), and `verify:ui` (headless Playwright checks).

Project-specific verification workflow lives in `.claude/skills/md3e-verify/SKILL.md` (symlinked at `.agents/skills`).
