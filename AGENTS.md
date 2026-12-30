---
description: Project conventions for vite-encore-plugin
---

# vite-encore-plugin Rules

## Stack & Tooling
- **Language:** Always use TypeScript (`.ts`); never add JavaScript test or source files.
- **Tests:** Write tests with **Vitest** (`tests/**/*.test.ts`), not `node:test`.
- **Lint & Format:** Use `oxlint` and `oxfmt` (configured via `.oxlintrc.json` and `.oxfmtrc.json`).
- **Build:** Bundle with `tsdown` (`tsdown.config.ts`). Follow `tsdown`'s default `.mjs`/`.d.mts` output extensions for Node entries and keep `package.json` `exports` aligned.
- **Workspaces:** Keep `example-projects/*` managed by the root `pnpm-workspace.yaml` using `workspace:*` (do not add nested `pnpm-workspace.yaml` files).

## API & Compatibility
- Avoid breaking changes to existing plugin options, exports, and builder methods.
- Keep `@deprecated` annotations on legacy Webpack Encore methods in `EncoreConfigBuilder` (`src/builder/index.ts`) to guide users toward native Vite config and plugin options, even when the methods remain functional for migration compatibility.
