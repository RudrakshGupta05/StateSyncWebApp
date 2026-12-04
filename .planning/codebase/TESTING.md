# Testing Patterns

**Analysis Date:** 2026-12-04

## Test Framework

**Runner:**
- Not detected — no test runner (`vitest`, `jest`, `playwright`, etc.) is installed in `package.json`
- No test script is defined in `package.json` (`scripts` only contains `dev`, `build`, `lint`, `preview`)

**Assertion Library:**
- Not detected

**Run Commands:**
```bash
npm run lint                                    # ESLint check across **/*.{js,jsx}
tsc -p convex/tsconfig.json --noEmit            # TypeScript check for convex/
npm run build                                   # Vite production bundle check
```

## Test File Organization

**Location:**
- No test files currently exist in `src/` or `convex/`
- Per `convex/_generated/ai/guidelines.md`, Convex backend tests belong under `convex/` using `convex-test`, `vitest`, and `@edge-runtime/vm`

**Naming:**
- Not established yet (`*.test.ts` / `*.test.jsx` recommended)

**Structure:**
```text
convex/          # Future Convex function tests (per convex/_generated/ai/guidelines.md)
src/features/    # Future co-located React component/model tests
```

## Test Structure

**Suite Organization:**
```typescript
// Recommended Convex test pattern from convex/_generated/ai/guidelines.md:
import { convexTest } from "convex-test";
const modules = import.meta.glob("./**/*.ts");
const t = convexTest(schema, modules);
```

**Patterns:**
- Not established yet in repository code

## Mocking

**Framework:** Not configured

**Patterns:**
- Not established yet

**What to Mock:**
- External Clerk JWT verification / identity can be simulated via `t.withIdentity(...)` when `convex-test` is added

**What NOT to Mock:**
- Convex database operations should run against `convex-test` rather than custom DB mocks (`convex/_generated/ai/guidelines.md`)

## Fixtures and Factories

**Test Data:**
```javascript
// Existing default state factory in src/features/workspace/model/workspace.js:
import { createDefaultWorkspace } from "./features/workspace/model/workspace";
const workspace = createDefaultWorkspace();
```

**Location:**
- `src/features/workspace/model/workspace.js` (`createDefaultWorkspace()`)

## Coverage

**Requirements:** None enforced

**View Coverage:**
- Not configured

## Test Types

**Unit Tests:**
- None currently present (candidate targets: `src/features/workspace/model/workspace.js`)

**Integration Tests:**
- None currently present (candidate targets: `AuthGate.jsx` auth gating, future Convex queries/mutations)

**E2E Tests:**
- Not used

## Common Patterns

**Async Testing:**
- Not established yet

**Error Testing:**
- Not established yet

---

*Testing analysis: 2026-12-04*
