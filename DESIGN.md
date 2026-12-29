# Design System (`DESIGN.md`)

Codified visual, surface, shape, spatial, and motion architecture for **tidal-trappist** (Astro + Tailwind CSS v4 + `@m3e/web` Material Design 3 Expressive + Nord palette).

## 1. Locked 3-Tier Surface Hierarchy

All layout chrome and containers follow a strict 3-tier tonal hierarchy:

| Tier | Role | Token | Light / Dark Behavior |
| --- | --- | --- | --- |
| Tier 0 | Page canvas | `--md-sys-color-surface` (`bg-surface`) | Polar base canvas (`#ECEFF4` / `#2E3440` family) |
| Tier 1 | Primary content containers, cards, sidebar TOC, music dock | `--md-sys-color-surface-container-low` (`bg-surface-container-low`) | Elevated quiet reading plane with `--md-sys-elevation-level1` |
| Tier 2 | Elevated/interactive hover, pressed, focus-visible, active tags | `--md-sys-color-surface-container-high` (`bg-surface-container-high`) | Clear tactile state shift without relying on shadows alone |

### Collapsible Container State-Layer Rule

Accordion headers integrated inside Tier 1 cards (`.callout[data-collapsible="true"] > .callout-title`, `details:not(.callout) > summary`) use subtle M3 tonal state-layer tints (`color-mix(in srgb, var(--md-sys-color-on-surface) 5% / 9%, transparent)`) rather than Tier 2 `--surface-container-high` slabs so light-mode cards avoid harsh band contrast, and keep their bottom corner radii constantly rounded when `[open]`.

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

Legacy CSS easing aliases (`--ease-emphasized`, `--ease-emphasized-decel`, `--ease-standard`, `--ease-out-expo`) in `src/styles/theme.css` remain allowed strictly for existing CSS transitions (`lightbox` GPU `border-radius`/`transform` FLIP, `details` chevron/reveal, and ambient layer crossfades); new interactive motion must use the WAAPI engine or `--spring-*` / `--md-sys-motion-easing-*` tokens.

### Semantic Duration Tokens

`--duration-press` (`100ms`), `--duration-toc-hover` (`160ms`), `--duration-page-out` (`180ms`), `--duration-page-in` (`280ms`), `--duration-bottom-pulse` (`580ms`), `--duration-shimmer` (`1800ms`), `--duration-footnote-target` (`3200ms`), `--duration-ambient-canvas` (`1100ms`), `--duration-ambient-in` (`1200ms`), `--duration-ambient-ribbon-a/b/c` (`22s` / `26s` / `18s`), `--duration-limit-sparkle` (`760ms`), `--duration-limit-sequence` (`3800ms`), `--duration-limit-reduced` (`2000ms`).

### GPU-Composited WAAPI Motion Engine (`src/utils/motion.ts`, `src/scripts/motion.ts`)

All interactive spring motion runs on the browser compositor via the Web Animations API (`element.animate()`) instead of per-frame main-thread `requestAnimationFrame` style loops:

- **Decoupled Spatial vs. Effects Springs**: Spatial motion (position, scale, rotation) runs on underdamped `spatial*` presets (`spatialFast` `380/28`, `spatialDefault` `280/26`, `press` `360/22`, `sheet` `300/28`) for crisp physical overshoot, while opacity/surface shifts run on independent critically damped `effects*` WAAPI tracks (`effectsFast` `1200 / 2*sqrt(1200)`, `effectsDefault` `680 / 2*sqrt(680)`) with strictly zero overshoot across tooltips, popovers (`#lang-menu`, `#toc-popover`, `.mobile-menu-sheet`), and `#bottom-pulse`.
- **Pre-Baked Spring Trajectories**: `bakeSpringTrajectory` samples the damped harmonic solver at ~120Hz (`8ms` step) until per-channel settle tolerance (`0.001` / `0.005` for `s`/`sx`/`sy`/`o`/`p`, `0.05` for pixels), emitting independent GPU keyframes played with `{ easing: "linear", fill: "forwards" }`.
- **Promise-Driven Cleanup**: `Promise.all(anims.map(a => a.finished))` drives post-exit `:popover-open` / `data-open` removal (`hidePopover()` runs *before* cancelling `fill: "forwards"` animations to prevent 1-frame flashes) and `will-change` cleanup.
- **Seamless Mid-Flight Interruption**: Before calling `animation.cancel()`, callers batch layout/computed reads (`getBoundingClientRect()`, `getComputedStyle(el).transform` matrix / `scale`, `opacity`), then launch the replacement WAAPI spring from the exact live composited state with zero snap or flash.
- **Tactile Press-and-Hold Physics**: Interactive triggers use `touch-action: manipulation` and WAAPI independent `scale` (`0.955` standard / `0.985` subtle). Pressing compresses and holds at target scale via `fill: "forwards"`; releasing via `pointerup`, `pointercancel`, `pointerleave`, `pointermove` (>10px threshold), capture-phase `scroll`, or `blur` springs smoothly back to `1.0`.
- **Connected Button Group Squeeze**: Button and chip clusters (`#menu-items`, `Pagination` `<nav>`, `m3e-chip-set`, `CreditCard` link rows, `.music-actions`, `.lightbox-toolbar`, `[data-md3-squeeze-group]`) compose WAAPI `translate3d`/`scale3d` neighbor repulsion on `pointerdown` (active `scaleX: 1.05`, adjacent row neighbors shifted `±3px` at `scaleX: 0.97` without width reflow) and spring back with `spatialFast` overshoot on release.
- **Swipe-to-Dismiss Momentum Handoff**: `bindSwipeToDismiss` coalesces pointer drags into a single `requestAnimationFrame` callback with rubber-banding, then hands release velocity directly into a `SPRING_PRESETS.sheet` WAAPI snap-back trajectory.

### Signature Micro-Interactions (Preserved)

- **Tooltip FLIP Handoff (`src/scripts/tooltips.ts`)**: `m3e-rich-tooltip` animates with a GPU WAAPI spring handoff (smooth position/size FLIP slide when moving between adjacent tooltips while open, plus spatial spring entrance, `sampleCloseEasing` spatial exit scaled proportionally to live opacity, and critically damped `effects*` opacity). Backed by `createTooltipGroupFsm()` enforcing the single-active-tooltip invariant, first-click close for hover-opened tooltips, synchronous in-place close cancellation (zero `hidePopover()`/`origShow()` gap frames), `OPENING` state protection against `data-tooltip-anim="prep"`, inline state holds across WAAPI handoffs, queued `toggle` reversal guards (`reversingTooltips`), superseded `origShow` cleanup, and mid-exit re-hover recovery. Firefox compatibility is preserved.
- **Origin-Aware Menu & Popover Reveals (`src/scripts/menus.ts`, `src/scripts/post.ts`, `src/scripts/navigation.ts`)**: `m3e-menu`, `#toc-popover`, and `.mobile-menu-sheet` animate from their trigger anchor using decoupled `spatialFast` geometry and `effectsFast` opacity WAAPI springs backed by `createOverlayFsm()` (`CLOSED -> OPENING -> OPEN -> CLOSING -> CLOSED`) with monotonic generation guards.
- **Expressive `Cookie_8` Shape Morphing (`src/components/MusicButton.astro`, `src/components/MusicPlayer.astro`, `src/scripts/motion.ts`)**: `.music-orb-shape` (`12px` concentric radius) and `#music-play` `.base` (`8px` square shape locked via `--m3e-icon-button-small-shape-round` / `--m3e-icon-button-small-shape-pressed-morph`) morph smoothly via 48-vertex `bakeShapeMorphTrajectory` `clip-path: polygon(...)` with split `morphToken`/`spinToken` guards between calm rounded squares (`idle`/`paused`/`error`), scalloped loading bloom (`loading`), and `Cookie_8` clover geometry with `12s` continuous GPU rotation while `playing` (leaving glyphs / counter-rotated `#music-play` `.wrapper` upright), clearing `will-change` whenever animations settle or pause.
- **Scroll-Linked Velocity Rubber-Banding (`src/scripts/motion.ts`)**: Fast flick scrolls apply clamped micro vertical elasticity (`scaleY` in `0.988..1.012`, origin matched to direction) on visible settled `Card` `<li>` wrappers and `.toc-side nav li` items without touching reveal animations or press scales, springing back to `1.0` via `spatialFast` on deceleration.
- **Desktop Header Active-Nav FLIP Pill (`src/scripts/motion.ts`)**: Locks final `width`/`height` once and animates only `translate3d(...) scale3d(..., 1)` on the GPU via WAAPI — zero per-frame layout recalculations and zero resting `will-change`.
- **Mobile-Safe GPU Reading Progress (`src/layouts/PostLayout.astro`, `src/scripts/post.ts`, `src/utils/scrollProgress.ts`)**: Resolves effective viewport height across `clientHeight`, `innerHeight`, and unzoomed `window.visualViewport.height` (subscribed to `visualViewport` resize/scroll events) so mobile browser chrome collapse reaches `100%` within `<= 2px` of bottom; renders via `transform: scaleX(var(--progress, 0))` on `transform-origin: left center` (`right center` in RTL) without per-frame track `backdrop-filter` readback and gating `will-change: transform` on `[data-active]`.
- **Velocity-Gated Bottom-Impact Shockwave (`src/scripts/motion.ts`, `src/layouts/Layout.astro`, `src/styles/global.css`)**: Tracks smoothed downward scroll velocity (`px/ms`) across a `120ms` peak window and gates arrival through `createManualScrollGate()` so only genuine manual scrolling (wheel, touch, scroll keys, scrollbar drag) triggers the impulse — never footnote/backref jumps, TOC links, back-to-top, or hash navigation. On fast arrival at bottom (`<= 2px`, `>= 2.4 px/ms`, `scrollTotal >= max(420px, 50% viewportHeight)`), `#bottom-pulse` renders a grounded landing aura (`effectsFast`/`effectsDefault` opacity) plus dual expanding radial shockwave rings (`::before` primary crest + `95ms`-delayed `::after` trailing ripple) behind content, paired with a staggered bottom-to-top kinetic impulse ripple across `footer` and visible settled blocks above it (`spatialFast` spring return, height-attenuated lift and squash).
- **Footnote Return Flash (`src/scripts/post.ts`, `src/styles/typography.css`, `src/styles/motion.css`)**: Clicking `a[data-footnote-backref]` highlights both the returning `a[data-footnote-ref]` badge (accent pop + subtle ring) and its containing `p`/`li`/`blockquote` line (soft `--primary-container` zero-layout-shift wash) for `--duration-footnote-target`, replaying cleanly on repeated jumps and disabled under `prefers-reduced-motion`.
- **Circular Theme Wipe (`src/scripts/theme.ts`, `src/scripts/motion.ts`, `src/utils/motion.ts`, `src/styles/global.css`)**: Toggling `#theme-btn` triggers a `document.startViewTransition` reveal driven by `playRadialWipe` and the ~120Hz pre-baked `bakeCircularWipeTrajectory` WAAPI spring (`computeCircularWipeRadius`, `SPRING_PRESETS.effectsDefault`), cancelling cleanly if re-triggered mid-flight and disabling root/group/dock crossfade conflicts via `html[data-theme-transition]`.
- **Magnetic `BackToTopButton` Pull (`src/scripts/motion.ts`)**: On fine pointers (`hover: hover` and `pointer: fine`), `#post-fab` tracks cursor offset within `±5px` (`computeMagneticPull`) using `SPRING_PRESETS.spatialFast` WAAPI `translate3d(...)` and springs back to rest via `SPRING_PRESETS.press` on `pointerleave` without conflicting with independent `scale` press-and-hold physics.
- **Ultra-Light Haptic Ticks (`src/utils/client.ts`)**: Rate-limited `8ms` `navigator.vibrate(8)` feedback (`triggerHapticTick`, suppressed when `prefers-reduced-motion: reduce)`) accompanies theme wipes, collapsible `<details>` toggles, swipe-to-dismiss commits, and velocity-gated bottom-wave arrivals.
- **Seekbar Morph (`SEEKBAR_SPRING_CSS`)**: Wavy `m3e-seekbar` compresses smoothly on drag without progress scripts overriding active user drags.
- **MusicButton Cold-Load Split Choreography**: Transform (`music-btn-transform`) and opacity (`music-btn-opacity`) run on separate spring tracks, followed by staggered orb (`music-orb-in`) and RTL-aware title/artist (`music-meta-in` / `music-meta-in-rtl`) entrances.
- **Tactile Press Feedback**: Interactive cards, dialog bubbles, flow steps, prose links (`.app-prose a`), `abbr.custom-tooltip`, and music links respond to `[data-pressed="true"]` via `createPressFsm()` (`IDLE -> PRESSED -> RELEASING -> IDLE`) resetting cleanly on `pointerup`, `pointercancel`, `pointerleave`, `pointermove` (>10px), `scroll`, `blur`, and `visibilitychange`.
- **Formal Contracts & Mathematical Verification**:
  - `src/utils/contract.ts`: `requires` / `ensures` / `invariant` helpers active in dev and Node tests and tree-shaken to zero cost in production builds (`!(env?.PROD === true && env.MODE !== "test")`).
  - Pure FSMs with monotonic generation tokens: `src/utils/overlayFsm.ts` (`createOverlayFsm`, `createTooltipGroupFsm`, `createPressFsm`), `src/utils/musicPlayerFsm.ts` (`createPlaybackFsm`, `createSeekbarFsm`), `src/utils/lightboxFsm.ts` (`createLightboxFsm`), and `src/utils/streakFsm.ts` (`createStreakFsm`). `src/scripts/theme.ts`, `src/scripts/codeBlocks.ts`, and `src/scripts/navigation.ts` carry generation guards on async transitions.
  - `src/utils/*.test.ts`: `node:test` + `fast-check` property-based and `T_duration ± 2ms` boundary-frame fuzzing suites validating FSM convergence, Audius server-pool/SSRF/fade invariants, spring stability, constant-vertex polygon morphing, mobile reading progress clamping, and pulse hysteresis.
- **Scroll-Aware Pointer Tracking (`src/scripts/superHover.ts`, `src/utils/superHoverConfig.ts`)**: `super-hover` replaces stale browser `:hover` states during wheel/trackpad/programmatic scrolls on fine pointers across post cards, credit cards, tag chips, TOC links, collapsible headers, footnotes/backrefs, heading `#` reveal anchors, tooltips, prose links, `Flow`, `Dialog`, `MusicButton`/`MusicLink`, and Pagefind results via `[data-super-hover-active]` (`sweptHitTest` disabled under `prefers-reduced-motion: reduce`), cleaning up cleanly on `astro:before-swap`.
- **Depth-Aware Media Parallax & GPU Shadow Discipline (`src/components/ParallaxImage.astro`, `src/scripts/parallaxImages.ts`, `src/utils/parallaxDepthMaps.ts`)**: Static MDX/article images upgrade lazily to `<img-auto-parallax>` using precomputed neural `src-depth` maps (`WebGPU` primary with `WebGL` fallback, zero runtime ONNX model downloads) and `IndexedDB` / `Cache API` storage for unmapped future assets, fading the underlying `::part(img)` bitmap once ready so alpha cutouts never ghost while keeping animated AVIFs and skeleton previews as plain `<Image>`. Opaque rounded media, WebGL parallax canvases, and lightbox zooms use `--image-box-shadow` / `--lightbox-box-shadow` (aligned to two shadow layers and matched `brightness() saturate() contrast()` filter lists for zero-pop CSS interpolation), reserving `filter: var(--*-drop-shadow)` strictly for `[data-parallax-transparent="true"]` / `[data-transparent="true"]` cutouts; lightbox open/close FLIP flights transition `filter` and `box-shadow` with critically damped `--spring-effects-fast`, compensate shadow pixel lengths by `1 / scale`, and snapshot live computed styles before cancelling active transitions so mid-open cancels never jump. Lightbox controls omit stacked `backdrop-filter` over `.lightbox-backdrop` and coalesce high-rate pointer/touch gestures in `requestAnimationFrame`.
- **Low-GPU Ambient & Seasonal Rendering (`src/scripts/season.ts`, `src/utils/season.ts`, `src/scripts/thanks.ts`)**: `.season-aurora` renders a single GPU-cached SVG radial-gradient ribbon with smooth fluent `ease-in-out` `translate3d` drift (zero CSS `blur()`, `mask-image`, `color-mix()`, or `scale()` resampling) inside `contain: layout paint style`; seasonal particles drift smoothly on a single seamless `200%`-height GPU-cached SVG `.season-track` behind content (`z-index: -1`, `contain: strict`, zero `<canvas>` or `requestAnimationFrame` loops), pausing both layers under fullscreen overlays and snapping statically under `prefers-reduced-motion: reduce`; the `/thanks` Nord wave skips unchanged SVG color writes and uses a `setTimeout`-gated `20 FPS` idle loop while restoring native refresh rate during active hovers or pulses.
- **Reduced Motion**: Every animated component and WAAPI driver respects `@media (prefers-reduced-motion: reduce)` by snapping morph shapes immediately without spin, disabling rubber-band / squeeze displacement, disabling `<img-auto-parallax>` WebGL/WebGPU motion and `super-hover` swept hit-testing, hiding `.bottom-pulse-layer`, and resetting transforms/opacity to resting values.

## 5. Component Inventory & Props API

Full per-component machine-readable contracts live in `design/astro-components/*.md` (separate from `design/components/` because `designspec` only auto-scans `.ts`/`.tsx`/`.js`/`.jsx` sources).

| Component | Import | Props | Notes |
| --- | --- | --- | --- |
| `Card` | `@/components/Card.astro` | `variant?: "h2" \| "h3"`, `index?: number`, `...CollectionEntry<"posts">` | Standard Tier 1 elevated post card with arrow badge & stagger index |
| `PostList` | `@/components/PostList.astro` | `posts`, `variant?: "h2" \| "h3"`, `startIndex?: number`, `class?: string` | Unified `<ul>` loop replacing page-level card duplication |
| `CreditCard` | `@/components/CreditCard.astro` | `item: ThanksCreditItem`, `staggerIndex: number`, `featured?: boolean` | Unified interactive/static/featured credit card with `<slot />` |
| `ExternalLinkIcon` | `@/components/ExternalLinkIcon.astro` | `class?: string` | Group-hover spring nudge external link glyph |
| `PostArticleShell` | `@/components/PostArticleShell.astro` | `title`, `pubDatetime`, `modDatetime?`, `timezone?`, `tocItems`, `Content`, `clientStrings`, `pagefindIgnore?` | Shared article header/TOC/body/divider/BackToTop shell with `meta` & `after` slots |
| `LinkButton` | `@/components/LinkButton.astro` | `variant`, `size`, `shape`, `disabled?`, `href?` (`string \| URL \| null`) | Canonical wrapper over `<m3e-button>` for all redirect/link buttons; auto-applies `rel="noopener noreferrer"` when `target="_blank"` |
| `Tag` | `@/components/Tag.astro` | `tag`, `tagName`, `size?: "sm" \| "lg"` | Elevated `<m3e-assist-chip>` using medium (`12px`) shape |
| `Tooltip` | `@/components/Tooltip.astro` | `term: string` | `<abbr>` trigger paired with `<m3e-rich-tooltip>` FLIP popover |
| `Dialog` | `@/components/Dialog.astro` | `class?: string` | `.m3-card-panel` (`28px`) container for `<DialogMessage>` rows |
| `Flow` | `@/components/Flow.astro` | `title?`, `cycleLabel?`, `class?: string` | `.m3-card-panel` (`28px`) container for `<FlowStep>` rail & cards |
| `MusicButton` | `@/components/MusicButton.astro` | `href`, `title`, `artist`, `loop?`, `class?` | Concentric `16px`/`12px` inline track card with split cold-load reveal |
| `MusicPlayer` | `@/components/MusicPlayer.astro` | — | Persistent bottom dock (`16px` outer / `8px` play button) with wavy seekbar |
| `MusicLink` | `@/components/MusicLink.astro` | `href`, `title`, `artist`, `loop?` | Inline tinted track reference with subtle spring icon tilt |
| `ParallaxImage` | `@/components/ParallaxImage.astro` | `src`, `alt`, `width?`, `height?`, `srcDepth?`, `strength?`, `smoothing?`, `focusBlur?`, `parallax?` | MDX `Image` replacement rendering `<img-auto-parallax>` with precomputed `src-depth` and animated/skeleton fallbacks |
| `Breadcrumb` | `@/components/Breadcrumb.astro` | — | Localized `<m3e-breadcrumb>` trail |

## 6. Automated Design Enforcement

Run the unified design-system suite before merging any UI change:

```bash
bun run lint:design
```

This runs, in parallel:
1. `bun run designspec` — verifies W3C DTCG tokens (`design/tokens.json`) and rules (`design/rules.md`).
2. `bun run lint` — ESLint (`deslop`, `slop`, `sonarjs`, `better-tailwindcss`, `eslint-plugin-astro`).
3. `bun run lint:tokens` — Stylelint (`postcss-html` + `stylelint-declaration-strict-value` + `stylelint-config-tailwindcss`) across `src/**/*.{css,astro}` banning hardcoded colors, radii, and transition/animation durations.
4. `bun run lint:duplication` — `jscpd` zero copy-paste check across `src/`.
5. `bun run lint:deadcode` — `knip` dead-code and unused export check.
6. `bun run lint:ast` — `@ast-grep/cli` structural rules (`sgconfig.yml`, `rules/*.yml`) plus `scripts/check-astro-guardrails.mjs` enforcing zero non-determinism in pure `src/utils/**`, centralized `.showPopover()`/`.hidePopover()` (`src/scripts/menus.ts`) and `.animate()` (`src/scripts/motion.ts`), zero arbitrary Tailwind brackets (prefer `text-label-small`, `rounded-(--md-sys-shape-corner-*)`), zero static inline `style="..."` attributes, and separate SVG files (`src/assets/icons/*.svg`) for all new vector graphics.
7. `src/utils/componentContracts.test.ts` — enforces `<LinkButton>` usage for all `href`-bearing buttons, `rel="noopener noreferrer"` on `target="_blank"`, `:global()` scoping for parent styles, and `thanks.astro` CTA parity.
8. `bun run lint:tsuka` — `@pfaulabs/tsuka` whole-program TypeScript anti-slop analysis (`tsuka.toml`), catching overwide contracts, semantic clones, repeated logic, write-only/unread state, and blocking I/O in async paths.

Run headless browser verification against a running local server (`http://localhost:3000`):

```bash
bun run verify:ui
```

`scripts/verify-ui.mjs` drives the global `playwright-cli` binary (headless Chromium) to validate light/dark modes, root `<html>` surface parity, responsive horizontal overflow (`320px..1440px`), header no-overlap, card/hero/callout/code radii, rounded open collapsible headers, prose link spring press, concentric `MusicButton`/`MusicPlayer` geometry (`|R_inner - (R_outer - pad)| <= 0.5px`), tooltip first-click close & mid-exit re-hover consistency, rapid track-switch morph stability, zero stuck state after chaos interaction, and console health (including zero `[DbC:*]` errors).

Run the full self-enforcing gate (typecheck, Prettier, design/static lint, `dependency-cruiser` purity boundaries, `lint:ast`, `lint:tsuka`, unit + `fast-check` + DST/trace snapshot tests, incremental Stryker mutation tests across pure FSMs, production build, and live browser verification):

```bash
bun run verify:all
```
