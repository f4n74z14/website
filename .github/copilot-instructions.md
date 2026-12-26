# Copilot Instructions (`tidal-trappist`)

Follow `AGENTS.md` as the primary engineering contract and obey the Source-of-Truth hierarchy:

1. Active task specification
2. `AGENTS.md`
3. `DESIGN.md`, `design/rules.md`, `design/tokens.json`, `design/astro-components/*.md`, `.dependency-cruiser.cjs`
4. Existing code

<!-- designspec:start -->

## Design System & UI Rules

- Use `bun` (`bun run`, `bun --bun`, `bun test`) with `bun.lock`.
- Before editing UI, read `DESIGN.md`, `design/astro-components/*.md`, `design/tokens.json`, and `design/rules.md`.
- Reuse components from `src/components/` and `@m3e/web` custom elements styled strictly through `--m3e-*` custom properties.
- Never hardcode hex/rgb/oklch values, raw Tailwind palette colors, arbitrary values, magic radii, or raw transition/animation durations.
- Keep `src/constants/nord.ts` as the sole JS/TS source for Nord hex values and `src/styles/theme.css` as the CSS token source.
- Keep `src/utils/` pure modules free of DOM/Astro/UI imports (enforced by `.dependency-cruiser.cjs`).
- Model stateful overlays, playback, lightbox, and easter-egg sequences through pure FSMs (`src/utils/*Fsm.ts`) with monotonic generation tokens and `src/utils/contract.ts` (`requires` / `ensures` / `invariant`).
- Drive interactive springs with `src/scripts/motion.ts` (`spatial*` for geometry, `effects*` for opacity) and always preserve `@media (prefers-reduced-motion: reduce)`.
- Run `bun run verify:all` (or at minimum `bun run typecheck && bun run format:check && bun run lint:design && bun run lint:arch && bun test src/utils && bun run build`) before finishing.

<!-- designspec:end -->
