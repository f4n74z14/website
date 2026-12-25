# Design rules

<!--
  Plain-language rules for people and AI agents. Keep each rule short and checkable.
  Deterministic rules (colors, variants, imports) are enforced by `designspec check`.
-->

- Use semantic color tokens (`--md-sys-color-*`, `bg-surface`, `text-muted-foreground`), never raw hex values or default Tailwind palette colors.
- Use M3E elevation (`--md-sys-elevation-level1`..`level5`) and motion tokens (`--duration-*`, `--spring-*`) defined in `src/styles/theme.css`.
- Use `@m3e/web` and `src/components` instead of ad-hoc native primitives for cards, buttons, menus, and tooltips.
- Route every redirect or `href`-bearing button (including credit card CTAs, navigation pills, and external links) through `src/components/LinkButton.astro` instead of raw `<m3e-button href>` or hardcoded button-like `<a>` elements, passing `:global(...)` selectors when styling custom classes from parent Astro scopes.
- One primary action per view.
