# Coding Conventions

**Analysis Date:** 2026-12-04

## Naming Patterns

**Files:**
- React component files use PascalCase `.jsx`: `src/App.jsx`, `src/features/auth/components/AuthGate.jsx`
- Plain JavaScript modules and schemas use lowercase/camelCase `.js`: `src/main.jsx`, `src/features/workspace/model/workspace.js`, `convex/schema.js`
- Convex configuration files use `.ts`: `convex/auth.config.ts`, `convex/convex.config.ts`

**Functions:**
- React components use PascalCase default function exports: `export default function App()`, `export default function AuthGate({ children })`
- Factory and event handler functions use camelCase: `createDefaultWorkspace()`, `toggleTask(id)`

**Variables:**
- Local state and constants use camelCase: `starterTasks`, `activeTaskId`, `completedCount`, `clerkKey`, `convexUrl`
- Environment variable keys use `UPPER_SNAKE_CASE` with `VITE_` prefix for client-exposed vars (`VITE_CLERK_PUBLISHABLE_KEY`, `VITE_CONVEX_URL`)

**Types:**
- TypeScript is used in `convex/auth.config.ts` (`import type { AuthConfig } from "convex/server"` with `satisfies AuthConfig`)
- Convex `strict: true` is enabled in `convex/tsconfig.json`

## Code Style

**Formatting:**
- 2-space indentation across JS, JSX, TS, JSON, and CSS files
- Application source files (`src/main.jsx`, `src/App.jsx`, `src/features/**`, `convex/**`) use double quotes and semicolons
- Tooling configs (`vite.config.js`, `eslint.config.js`) use single quotes without semicolons
- No `.prettierrc` file is present (even though `prettier` exists transitively in `node_modules/.bin/`)

**Linting:**
- ESLint flat config in `eslint.config.js` runs on `**/*.{js,jsx}` (`npm run lint`)
- Extends `js.configs.recommended`, `reactHooks.configs.flat.recommended`, and `reactRefresh.configs.vite`
- Ignores `dist/` (note: `.ts` files in `convex/` are checked by `tsc -p convex/tsconfig.json --noEmit`, not ESLint)

## Import Organization

**Order:**
1. External framework/library imports (`react`, `react-dom/client`, `@clerk/react`, `convex/*`)
2. Local relative module imports (`./App.jsx`)
3. CSS imports (`./index.css`, `./App.css`)

**Path Aliases:**
- None configured (`vite.config.js` uses standard relative imports)

## Error Handling

**Patterns:**
- Startup configuration errors throw immediately with an explicit message (`src/main.jsx:12-14`)
- Async auth loading and unauthenticated states return explicit early UI states in components (`src/features/auth/components/AuthGate.jsx:6-22`)

## Logging

**Framework:** Standard runtime (`console` / thrown `Error`)

**Patterns:**
- No `console.log` calls are currently left in application source files

## Comments

**When to Comment:**
- Minimal comments; code relies on self-descriptive naming (`createDefaultWorkspace`, `AuthGate`, `toggleTask`)
- Template/config files preserve standard comments (`convex/tsconfig.json`, `vite.config.js`)

**JSDoc/TSDoc:**
- Not used in `src/`; present in generated files under `convex/_generated/`

## Function Design

**Size:** Small, focused functions (`App.jsx` is 88 lines, `AuthGate.jsx` is 25 lines, `workspace.js` is 47 lines)

**Parameters:**
- React components destructure props (`{ children }` in `AuthGate.jsx`)
- State updates use functional updaters when deriving from previous state (`setTasks((currentTasks) => ...)` in `src/App.jsx:20`)

**Return Values:**
- Pure factory helpers return plain JSON-serializable objects (`createDefaultWorkspace()` in `src/features/workspace/model/workspace.js`)

## Module Design

**Exports:**
- Components use default function exports (`export default function App()`, `export default function AuthGate(...)`)
- Utilities/models use named function exports (`export function createDefaultWorkspace()`)
- Convex config/schema files use default exports (`export default defineSchema(...)`, `export default app`, `export default { ... } satisfies AuthConfig`)

**Barrel Files:**
- None used

---

*Convention analysis: 2026-12-04*
