# Design System (`DESIGN.md`)

Codified visual, surface, shape, spatial, and motion architecture for **tidal-trappist** (Astro + Tailwind CSS v4 + `@m3e/web` Material Design 3 Expressive + Nord palette).

## 1. Locked 3-Tier Surface Hierarchy

All layout chrome and containers follow a strict 3-tier tonal hierarchy:

| Tier | Role | Token | Light / Dark Behavior |
| --- | --- | --- | --- |
| Tier 0 | Page canvas | `--md-sys-color-surface` (`bg-surface`) | Polar base canvas (`#ECEFF4` / `#2E3440` family) |
| Tier 1 | Primary content containers, cards, sidebar TOC, music dock | `--md-sys-color-surface-container-low` (`bg-surface-container-low`) | Elevated quiet reading plane with `--md-sys-elevation-level1` |
| Tier 2 | Elevated/interactive hover, pressed, focus-visible, active tags | `--md-sys-color-surface-container-high` (`bg-surface-container-high`) | Clear tactile state shift without relying on shadows alone |

### Floating Overlay Rule

Top-layer popovers, menus, and tooltips (`m3e-menu`, `m3e-rich-tooltip`, `.m3-floating-sheet`, `#toc-popover`, `.mobile-menu-sheet`) sit *above* Tier 1 cards and Tier 2 interactive states. To maintain crisp tonal separation in both modes:

- **Light mode**: `--md-sys-color-surface-container-lowest` with `--md-sys-elevation-level2` and subtle `--outline-variant` border.
- **Dark mode**: `--md-sys-color-surface-container-high` with `--md-sys-elevation-level2` and subtle `--outline-variant` border.

## 2. Locked Shape Scale & Explicit Exceptions

All border radii consume `--md-sys-shape-corner-*` tokens. Magic radii (`13px`, `14px`, `17px`, `18px`, `20px`, `24px`, `32px`) are banned.

| Role | Token | Value | Applies To |
| --- | --- | --- | --- |
| Standard cards & major panels | `--md-sys-shape-corner-large` | `16px` | `Card`, `CreditCard`, `MusicButton` outer shell, `MusicPlayer` dock, TOC aside, footnotes box, table wrapper, `<details>`, `.m3-flow-card`, `.m3-flow-cycle-label` |
| Code, callouts, media, menus, tooltips | `--md-sys-shape-corner-medium` | `12px` | `pre.astro-code`, `blockquote`, `.callout`, `m3e-menu`, `m3e-rich-tooltip`, `.m3-floating-sheet`, `#toc-popover`, `Tag` chip, `.music-link`, `.m3-flow-node` |
| Chips, tags, badges, pill buttons, arrows | `--md-sys-shape-corner-full` | `9999px` | Icon buttons, circular badges, `.post-card-arrow-wrap`, `.season-aurora-band`, `.m3-flow-line`, button pills (`calc(height / 2)`) |
| Fine inline marks | `--md-sys-shape-corner-extra-small` | `4px` | `abbr.custom-tooltip`, footnotes ref badge, task checkboxes, `<mark>` |

### Explicit Exceptions

1. **Expressive Hero / Panel (`28px`)**: `--md-sys-shape-corner-extra-large` (`28px`) is allowed **strictly** for `.m3-card-hero` and `.m3-card-panel` (`Dialog`, `Flow`).
2. **Concentric Token Math (`outer - padding`)**:
   - `MusicButton.astro`: `--music-btn-radius: var(--md-sys-shape-corner-large)` (`16px`), `--music-btn-pad: 0.25rem` (`4px`), orb `border-radius: calc(var(--music-btn-radius) - var(--music-btn-pad))` (`12px`).
   - `MusicPlayer.astro`: `--music-dock-radius: var(--md-sys-shape-corner-large)` (`16px`), `--music-dock-pad: 0.5rem` (`8px`), play button `--m3e-icon-button-small-shape-square: calc(var(--music-dock-radius) - var(--music-dock-pad))` (`8px`).
   - `m3e-menu` items: `calc(var(--md-sys-shape-corner-medium) - 0.25rem)` (`8px` inside `12px` menu with `4px` padding).

## 3. Spatial Grid

All gaps, padding, and margins align to a strict `4px` / `8px` (`0.25rem` / `0.5rem`) grid unless optically offsetting an icon button's intrinsic touch-target inset (documented inline).

## 4. Motion & Interaction Specification

All `@keyframes` live in `src/styles/motion.css`, and all easing/duration tokens live in `src/styles/theme.css`. Generic `opacity: 0 -> 1` fallback fades are banned.

### Unified Spring Curves

| Token | Role |
| --- | --- |
| `--spring-spatial-fast` / `--duration-spatial-fast` | Tactile presses, icon nudges, orb scale, glyph swaps |
| `--spring-spatial-default` / `--duration-spatial-default` | Card reveals, dock slide-in, dialog/flow entrances, button transforms |
| `--spring-effects-fast` / `--duration-effects-fast` | Quick color/opacity state transitions |
| `--spring-effects-default` / `--duration-effects-default` | Surface hover shifts, arrow badge color shifts |
| `--spring-sheet-close` / `--duration-sheet-close` | Decisive dismissal of floating docks and sheets |
| `--md-sys-motion-easing-out-expo` | Smooth exponential deceleration for page/metadata reveals |
| `--md-sys-motion-easing-drawer` | Origin-aware drawer/popover settles |

### Semantic Duration Tokens

`--duration-press` (`100ms`), `--duration-toc-hover` (`160ms`), `--duration-page-out` (`180ms`), `--duration-page-in` (`280ms`), `--duration-bottom-pulse` (`580ms`), `--duration-shimmer` (`1800ms`), `--duration-footnote-target` (`3200ms`), `--duration-ambient-canvas` (`1100ms`), `--duration-ambient-in` (`1200ms`), `--duration-ambient-ribbon-a/b/c` (`22s` / `26s` / `18s`), `--duration-limit-sparkle` (`760ms`), `--duration-limit-sequence` (`3800ms`), `--duration-limit-reduced` (`2000ms`).

### GPU-Composited WAAPI Motion Engine (`src/utils/motion.ts`, `src/scripts/motion.ts`)

All interactive spring motion runs on the browser compositor via the Web Animations API (`element.animate()`) instead of per-frame main-thread `requestAnimationFrame` style loops:

- **Pre-Baked Spring Trajectories**: `bakeSpringTrajectory` samples the exact damped harmonic solver (`SPRING_PRESETS`: `spatialFast` `380/28`, `spatialDefault` `280/26`, `press` `360/22`, `sheet` `300/28`) at ~120Hz (`8ms` step) until per-channel settle tolerance (`0.001` / `0.005` for normalized `s`/`sx`/`sy`/`o`, `0.05` for pixels), emitting `translate3d(...) scale3d(..., 1)` + `opacity` keyframes played with `{ easing: "linear", fill: "forwards" }`.
- **Promise-Driven Cleanup**: `animation.finished` drives post-exit `:popover-open` removal (`hidePopover()` runs *before* cancelling the `fill: "forwards"` animation to prevent 1-frame flashes) and `will-change` cleanup.
- **Seamless Mid-Flight Interruption**: Before calling `animation.cancel()`, callers batch layout/computed reads (`getBoundingClientRect()`, `getComputedStyle(el).transform` matrix / `scale`, `opacity`), then launch the replacement WAAPI spring from the exact live composited state with zero snap or flash.
- **Tactile Press-and-Hold Physics**: All interactive triggers (`m3e-button`, `m3e-icon-button`, `m3e-assist-chip`, `m3e-card.music-button`, `m3e-card.m3-card-host`, `#post-fab`, `m3e-fab`, `a[data-site-brand]`, `.pagefind-ui__button`, `<summary>`, collapsible callout titles, flow/dialog items, footnote refs/backrefs, heading links, music links, TOC links, tooltip triggers) use `touch-action: manipulation` and WAAPI independent `scale` (`0.955` standard / `0.985` subtle) with no conflicting CSS `:active` transform scales. Pressing compresses and holds at target scale via `fill: "forwards"`; releasing via `pointerup`, `pointercancel`, `pointerleave`, `pointermove` (>10px scroll threshold), capture-phase `scroll`, or window `blur` springs smoothly back to `1.0` with natural overshoot.
- **Swipe-to-Dismiss Momentum Handoff**: `bindSwipeToDismiss` coalesces pointer drags into a single `requestAnimationFrame` callback with rubber-banding, then hands release velocity directly into a `SPRING_PRESETS.sheet` WAAPI snap-back trajectory.

### Signature Micro-Interactions (Preserved)

- **Tooltip FLIP Handoff (`src/scripts/tooltips.ts`)**: `m3e-rich-tooltip` animates with a GPU WAAPI spring handoff (smooth position/size FLIP slide when moving between adjacent tooltips while open, plus spring entrance and `sampleCloseEasing` WAAPI exit). Firefox compatibility is preserved.
- **Origin-Aware Menu & Popover Reveals (`src/scripts/menus.ts`, `src/scripts/post.ts`)**: `m3e-menu`, `#toc-popover`, and `.mobile-menu-sheet` animate from their trigger anchor using GPU WAAPI springs (enter) and `sampleCloseEasing` WAAPI exits with batched reads before writes.
- **Desktop Header Active-Nav FLIP Pill (`src/scripts/motion.ts`)**: Locks final `width`/`height` once and animates only `translate3d(...) scale3d(..., 1)` on the GPU via WAAPI — zero per-frame layout recalculations.
- **Mobile-Safe GPU Reading Progress (`src/layouts/PostLayout.astro`, `src/scripts/post.ts`, `src/utils/scrollProgress.ts`)**: Resolves effective viewport height across `clientHeight`, `innerHeight`, and unzoomed `window.visualViewport.height` (subscribed to `visualViewport` resize/scroll events) so mobile browser chrome collapse reaches `100%` within `<= 2px` of bottom; renders via `transform: scaleX(var(--progress, 0))` on `transform-origin: left center` (`right center` in RTL).
- **Velocity-Gated Bottom-of-Site Wave (`src/scripts/motion.ts`, `src/layouts/Layout.astro`)**: Tracks smoothed downward scroll velocity (`px/ms`) across a `120ms` peak window and fires a fixed `z-index: -1` WAAPI bottom-to-top aurora sweep on `#bottom-pulse` (tinted via `--md-sys-color-surface-tint`, `--md-sys-color-primary`, and Nord aurora tokens) only on sufficiently long pages (`scrollTotal >= max(420px, 50% viewportHeight)`) when hitting bottom (`<= 2px`) at `>= 2.4 px/ms`, with `100px` upward-scroll hysteresis and live mid-flight interruption handling.
- **Circular Theme Wipe (`src/scripts/theme.ts`, `src/styles/global.css`)**: Toggling `#theme-btn` triggers a `document.startViewTransition` WAAPI `clip-path: circle(...)` reveal radiating from the button's center (`computeCircularWipeRadius`, `--duration-spatial-default`, `--ease-out-expo`), cancelling cleanly if re-triggered mid-flight and disabling root/dock crossfade conflicts via `html[data-theme-transition]`.
- **Magnetic `BackToTopButton` Pull (`src/scripts/motion.ts`)**: On fine pointers (`hover: hover` and `pointer: fine`), `#post-fab` tracks cursor offset within `±5px` (`computeMagneticPull`) using `SPRING_PRESETS.spatialFast` WAAPI `translate3d(...)` and springs back to rest via `SPRING_PRESETS.press` on `pointerleave` without conflicting with independent `scale` press-and-hold physics.
- **Ultra-Light Haptic Ticks (`src/utils/client.ts`)**: Rate-limited `8ms` `navigator.vibrate(8)` feedback (`triggerHapticTick`, suppressed when `prefers-reduced-motion: reduce)`) accompanies theme wipes, collapsible `<details>` toggles, swipe-to-dismiss commits, and velocity-gated bottom-wave arrivals.
- **Seekbar Morph (`SEEKBAR_SPRING_CSS`)**: Wavy `m3e-seekbar` compresses smoothly on drag without progress scripts overriding active user drags.
- **MusicButton Cold-Load Split Choreography**: Transform (`music-btn-transform`) and opacity (`music-btn-opacity`) run on separate spring tracks, followed by staggered orb (`music-orb-in`) and RTL-aware title/artist (`music-meta-in` / `music-meta-in-rtl`) entrances.
- **Tactile Press Feedback**: Interactive cards, dialog bubbles, flow steps, and music links respond to `[data-pressed="true"]` with layered inner icon nudges and Tier 2 surface transitions paired with the outer WAAPI press spring.
- **Reduced Motion**: Every animated component and WAAPI driver respects `@media (prefers-reduced-motion: reduce)` by snapping instantly, disabling transitions/animations, hiding `.bottom-pulse-layer`, and resetting transforms/opacity to resting values.

## 5. Component Inventory & Props API

Full per-component machine-readable contracts live in `design/astro-components/*.md` (separate from `design/components/` because `designspec` only auto-scans `.ts`/`.tsx`/`.js`/`.jsx` sources).

| Component | Import | Props | Notes |
| --- | --- | --- | --- |
| `Card` | `@/components/Card.astro` | `variant?: "h2" \| "h3"`, `index?: number`, `...CollectionEntry<"posts">` | Standard Tier 1 elevated post card with arrow badge & stagger index |
| `PostList` | `@/components/PostList.astro` | `posts`, `variant?: "h2" \| "h3"`, `startIndex?: number`, `class?: string` | Unified `<ul>` loop replacing page-level card duplication |
| `CreditCard` | `@/components/CreditCard.astro` | `item: ThanksCreditItem`, `staggerIndex: number`, `featured?: boolean` | Unified interactive/static/featured credit card with `<slot />` |
| `ExternalLinkIcon` | `@/components/ExternalLinkIcon.astro` | `class?: string` | Group-hover spring nudge external link glyph |
| `PostArticleShell` | `@/components/PostArticleShell.astro` | `title`, `pubDatetime`, `modDatetime?`, `timezone?`, `tocItems`, `Content`, `clientStrings`, `pagefindIgnore?` | Shared article header/TOC/body/divider/BackToTop shell with `meta` & `after` slots |
| `LinkButton` | `@/components/LinkButton.astro` | `variant`, `size`, `shape`, `disabled?`, `href?` | Wrapper over `<m3e-button>` |
| `Tag` | `@/components/Tag.astro` | `tag`, `tagName`, `size?: "sm" \| "lg"` | Elevated `<m3e-assist-chip>` using medium (`12px`) shape |
| `Tooltip` | `@/components/Tooltip.astro` | `term: string` | `<abbr>` trigger paired with `<m3e-rich-tooltip>` FLIP popover |
| `Dialog` | `@/components/Dialog.astro` | `class?: string` | `.m3-card-panel` (`28px`) container for `<DialogMessage>` rows |
| `Flow` | `@/components/Flow.astro` | `title?`, `cycleLabel?`, `class?: string` | `.m3-card-panel` (`28px`) container for `<FlowStep>` rail & cards |
| `MusicButton` | `@/components/MusicButton.astro` | `href`, `title`, `artist`, `loop?`, `class?` | Concentric `16px`/`12px` inline track card with split cold-load reveal |
| `MusicPlayer` | `@/components/MusicPlayer.astro` | — | Persistent bottom dock (`16px` outer / `8px` play button) with wavy seekbar |
| `MusicLink` | `@/components/MusicLink.astro` | `href`, `title`, `artist`, `loop?` | Inline tinted track reference with subtle spring icon tilt |
| `Breadcrumb` | `@/components/Breadcrumb.astro` | — | Localized `<m3e-breadcrumb>` trail |

## 6. Automated Design Enforcement

Run the unified design-system suite before merging any UI change:

```bash
npm run lint:design
```

This runs, in order:
1. `npm run designspec` — verifies W3C DTCG tokens (`design/tokens.json`) and rules (`design/rules.md`).
2. `npm run lint` — ESLint (`deslop`, `slop`, `sonarjs`, `better-tailwindcss`, `eslint-plugin-astro`).
3. `npm run lint:tokens` — Stylelint (`postcss-html` + `stylelint-declaration-strict-value` + `stylelint-config-tailwindcss`) across `src/**/*.{css,astro}` banning hardcoded colors, radii, and transition/animation durations.
4. `npm run lint:duplication` — `jscpd` zero copy-paste check across `src/`.
5. `npm run lint:deadcode` — `knip` dead-code and unused export check.

Run headless browser verification against a running local server (`http://localhost:3000`):

```bash
npm run verify:ui
```

`scripts/verify-ui.mjs` drives the global `playwright-cli` binary (headless Chromium) to validate light/dark modes, horizontal overflow, card/hero/callout/code radii, concentric `MusicButton`/`MusicPlayer` geometry, Floating Overlay contrast, and console health.
