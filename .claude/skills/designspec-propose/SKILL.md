---
name: designspec-propose
description: Use when a UI task needs a token, variant or component that the project's design system (designspec) does not provide, or to find what the design system is missing. Opens, implements and verifies design system change proposals instead of inventing values inline.
---

# Changing the design system

The design system is described by the nearest `designspec.config.json` above the file you are editing
(in a monorepo each app has its own). Its spec folder (`specDir`, default `design/`) sits next to it.

1. **Explore.** `npx designspec-kit explore` (or the `explore_design_system` MCP tool) shows where code works around the
   design system: overrides repeated on a component point at a missing variant, values repeated as hardcoded
   colors or arbitrary values at a missing token. Confirm the need isn't covered (`components/*.md`, `tokens.json`).
2. **Propose.** `propose_change` (MCP) or `npx designspec-kit propose <kebab-case-name>` (e.g. `add-warning-color`).
   Write why, what changes, and the options you rejected, and fill the front matter with the expected spec changes:
   `tokens: { add: [--warning] }`, `components: { add: [Toast] }`, `variants: { Panel.padding: { add: [compact] } }`.
3. **Apply.** Change the code (token sources, components in the UI directory), then `npx designspec-kit apply <name>`:
   it syncs the spec, migrates className overrides to the new variant, ticks its tasks and verifies.
4. **Verify.** `npx designspec-kit verify <name>` passes when every declared change is in code, nothing undeclared
   changed and the tasks are done. Fix what it reports.
5. Tell the user the proposal is ready for review in the pull request. After the merge,
   `npx designspec-kit archive <name>` moves it to the archive.
