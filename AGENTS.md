# Agent instructions

<!-- designspec:start -->
## Design system

This project's design system is defined in `design/` and enforced in CI by designspec.
Before writing or changing UI:

1. Read `design/components/*.md`, `design/tokens.json` and `design/rules.md`.
2. Reuse components from `@/components/ui`; use only the variants listed in their spec.
3. Never hardcode colors, use raw Tailwind palette colors or arbitrary values. Use token utilities like `bg-primary`.
4. If the design system doesn't cover what you need, don't invent it: run `npx designspec-kit propose <name>`.
5. Run `npx designspec-kit check` before you finish.
<!-- designspec:end -->
