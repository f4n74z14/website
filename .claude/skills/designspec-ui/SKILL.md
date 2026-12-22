---
name: designspec-ui
description: Use whenever building or changing UI (pages, components, styles, className, React Native styles) in a project with a designspec.config.json. Loads the design system spec so new UI uses existing tokens and components instead of hardcoded values.
---

# Building UI with the design system

The design system is described by the nearest `designspec.config.json` above the file you are editing
(in a monorepo each app has its own). Its spec folder (`specDir`, default `design/`) sits next to it. CI blocks pull requests that drift from it, so follow it from the start.

## Before writing UI

If a `designspec` MCP server is available (`designspec` or `designspec-<app>`), prefer its tools: `list_components`,
`get_component`, `find_tokens` (pass `color` to find the closest token, and `file` to respect zones), `check_code`
and `propose_change`. Otherwise read the files in the spec folder:

1. `components/*.md`: each component's `import` path, `exports`, allowed `variants`, what its variants
   `controls` and the native elements it `replaces`. Read the spec of every component you plan to use.
2. `tokens.json` for colors, radii and spacing. On the web use them through utilities (e.g. `bg-primary`,
   `text-muted-foreground`, `rounded-lg`) or `var(--token)`. In React Native import them from the theme: each
   token's `code` (e.g. `spacing.md`, `colors.label`) is how to reference it.
3. `rules.md`.

## While writing UI

- Import components from their spec's `import` path. Don't use native `<button>`, `<input>` or React Native
  primitives (`Text`, `TouchableOpacity`) when a component `replaces` them.
- Don't import headless primitives (Base UI, Radix) outside the UI directory; use the wrapper.
- No hex/rgb/oklch values, no Tailwind palette colors (`bg-red-500`), no arbitrary values (`p-[13px]`),
  no raw numbers for spacing or radius in React Native styles (`padding: 16` → `spacing.md`).
- Only use variant values listed in the component spec, and don't override what a variant controls
  (see `controls`) with classes: pick a different variant instead.

## When the design system doesn't cover it

Don't invent a new color, variant or component inline. Use the `designspec-propose` skill.
If a one-off exception is truly needed, add `// designspec-ignore-next-line <rule>: <reason>` above the line.

## Before finishing

Run `check_code` (MCP) or `npx designspec-kit check <files>` from the project folder and fix every error.
`npx designspec-kit fix` rewrites exact variant overrides safely.
