---
name: designspec-figma
description: Use when asked to compare, check or sync Figma variables (design tokens) with the code's design system, in a project with a designspec.config.json. Needs the Figma MCP server.
---

# Comparing and syncing Figma with code

The design system is described by the nearest `designspec.config.json` above the file you are editing
(in a monorepo each app has its own). Its spec folder (`specDir`, default `design/`) sits next to it. Code is the source of truth for values; Figma follows it. Differences that come from a
design decision go through a proposal (`designspec-propose`), not straight into code.

You need the Figma MCP server (`use_figma`) and the Figma file: `figma.fileKey` in the config, or ask the user.

1. **Export.** Get the script from the designspec MCP tool `figma_export_script` (or `npx designspec-kit figma export-script`)
   and run it with `use_figma` on the file. It only reads. It exports variables that have WEB code syntax.
2. **Compare.** Pass the result to `figma_diff` (or save it and run `npx designspec-kit figma diff <file>`).
   Show the user the differences per token and mode, plus tokens only in Figma or only in code.
3. **Decide with the user**, token by token: should Figma follow the code, or is the code out of date?
   - Figma follows code: get a script from `figma_push_script` with those tokens, show the user the listed
     changes, and run it with `use_figma` only after they agree. It writes aliases where the code uses one.
   - Code should change: open a proposal, change the token source, run `npx designspec-kit sync`.
4. Run the export and comparison again to confirm.

Never write to Figma without the user's go-ahead for those specific changes.
