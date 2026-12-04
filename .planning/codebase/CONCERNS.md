# Codebase Concerns

**Analysis Date:** 2026-12-04

## Tech Debt

**Undeclared `@clerk/react` Dependency:**
- Issue: `src/main.jsx` and `src/features/auth/components/AuthGate.jsx` import `@clerk/react` (`6.19.7` exists in `node_modules/@clerk/react`), but `@clerk/react` is missing from `package.json` `dependencies`.
- Files: `package.json`, `src/main.jsx`, `src/features/auth/components/AuthGate.jsx`
- Impact: A clean `npm install` or CI build on another machine will fail with module-not-found errors for `@clerk/react`.
- Fix approach: Add `@clerk/react` explicitly via `npm install @clerk/react`.

**Conflicting / Incomplete Auth Setup (Clerk vs `@convex-dev/auth`):**
- Issue: `convex/convex.config.ts` mounts `@convex-dev/auth` (`auth`, `authPassword`, `authUsername`), while `src/main.jsx`, `src/features/auth/components/AuthGate.jsx`, `convex/auth.config.ts`, and `.env.local` configure Clerk (`@clerk/react` + `ConvexProviderWithClerk` + `CLERK_FRONTEND_API_URL`).
- Files: `convex/convex.config.ts`, `convex/auth.config.ts`, `src/main.jsx`, `src/features/auth/components/AuthGate.jsx`, `package.json`
- Impact: Two competing auth stacks exist in the repo; neither is connected to `App.jsx` or backend user/workspace functions yet.
- Fix approach: Standardize on one auth provider (Clerk or `@convex-dev/auth`) and remove the unused configuration/dependencies.

**Frontend-to-Backend Disconnection:**
- Issue: `src/App.jsx` uses hardcoded `starterTasks` and local `useState` ("● Saved on this device"), `AuthGate` is never mounted, and `convex/` contains zero queries or mutations.
- Files: `src/App.jsx`, `src/features/auth/components/AuthGate.jsx`, `src/features/workspace/`
- Impact: Workspace state is ephemeral and resets on reload; multi-device state sync (the core app goal) is not yet implemented.
- Fix approach: Wrap app routes/content in `AuthGate`, implement Convex workspace/user queries and mutations in `convex/`, and wire `src/features/workspace/{api,hooks,components}/`.

**Model-to-Schema Field & Type Drift:**
- Issue: `createDefaultWorkspace()` in `src/features/workspace/model/workspace.js` uses `id: "website-redesign"` and `updatedAt: new Date().toISOString()` (string), whereas `convex/schema.js` expects `workspaceId: v.string()`, `ownerId: v.id("users")`, and `updatedAt: v.number()` (epoch ms). Task IDs also differ (`"site-structure"` string in `workspace.js` vs numeric `1..4` in `src/App.jsx`).
- Files: `src/features/workspace/model/workspace.js`, `convex/schema.js`, `src/App.jsx`
- Impact: Passing client objects directly to Convex mutations will fail schema validation.
- Fix approach: Align `workspace.js` and `App.jsx` task/workspace shapes with `convex/schema.js` (`workspaceId`, numeric `updatedAt: Date.now()`, string task IDs).

## Known Bugs

**Missing `@clerk/react` in `package.json`:**
- Symptoms: Clean installs miss `@clerk/react` required by `src/main.jsx` and `src/features/auth/components/AuthGate.jsx`.
- Files: `package.json`, `src/main.jsx`
- Trigger: Deleting `node_modules` and running `npm ci` or `npm install`.
- Workaround: Currently works locally only because `@clerk/react@6.19.7` is already present in `node_modules`.

**Unused ESLint Disable Warning in Generated Convex File:**
- Symptoms: `npm run lint` emits a warning on line 1 of `convex/_generated/api.js` (`Unused eslint-disable directive`).
- Files: `convex/_generated/api.js`, `eslint.config.js`
- Trigger: Running `npm run lint`.
- Workaround: Ignore `convex/_generated` in `eslint.config.js` if desired.

## Security Considerations

**Unauthenticated Access & Missing Authorization Layer:**
- Risk: Once Convex queries/mutations are added, forgetting server-side `ctx.auth.getUserIdentity()` checks would expose or allow mutating other users' `workspaces` documents.
- Files: `convex/schema.js`, `convex/auth.config.ts`, `src/features/auth/components/AuthGate.jsx`
- Current mitigation: `AuthGate.jsx` exists for client gating, `convex/auth.config.ts` is configured, and no public Convex functions exist yet.
- Recommendations: Always derive `ownerId` from `ctx.auth.getUserIdentity()` (`tokenIdentifier`) on the server and query via `by_owner_and_workspace` (`convex/_generated/ai/guidelines.md`).

**Convex Deployment Env Var Requirement:**
- Risk: `convex/auth.config.ts` reads `process.env.CLERK_FRONTEND_API_URL!` on Convex's backend; if set only in `.env.local` and not pushed to the Convex deployment, auth verification will fail in Convex.
- Files: `convex/auth.config.ts`, `.env.local`
- Current mitigation: `process.env.CLERK_FRONTEND_API_URL!` is typed via `@types/node`.
- Recommendations: Verify `npx convex env list` includes `CLERK_FRONTEND_API_URL` on the target deployment.

## Performance Bottlenecks

- Not applicable at current codebase size (no backend queries or heavy client rendering loops yet).

## Fragile Areas

**Generated Convex Artifacts vs `convex.config.ts`:**
- Files: `convex/_generated/server.d.ts`, `convex/convex.config.ts`, `convex/schema.js`
- Why fragile: `convex/_generated/` artifacts become stale whenever `convex.config.ts` or `convex/schema.js` changes without running `npx convex dev` / `npx convex codegen`.
- Safe modification: Run `npx convex dev` (or `npx convex codegen`) after editing `convex/schema.js` or `convex/convex.config.ts`.

## Scaling Limits

- Single-document `tasks` array in `workspaces` (`convex/schema.js:17-23`) is subject to Convex's array limit (8,192 elements) and document size limit (`1 MiB`); fine for personal project checklists, but would require a child table if scaled to large task lists.

## Dependencies at Risk

**`vite` `^8.4.0` / `eslint` `^10.15.0` / `react` `^19.3.1`:**
- Risk: Very recent major versions paired with `@convex-dev/auth` `^2.1.0` and `@clerk/react` `6.19.7` (missing from `package.json`).
- Impact: Peer dependency mismatches or missing packages on clean install.
- Migration plan: Pin/declare `@clerk/react` in `package.json` and run `npm run build` + `npx convex dev` after dependency updates.

## Missing Critical Features

**Convex Workspace Sync API:**
- Problem: No queries or mutations exist in `convex/` to load, create, or save user workspaces, and no conflict/version resolution uses `workspaces.version` (`convex/schema.js:34`).
- Blocks: Persistent state across devices and sessions ("ResumeDesk" core product capability).

## Test Coverage Gaps

**Zero Automated Test Coverage:**
- What's not tested: Workspace state transitions, `createDefaultWorkspace` schema compatibility, `AuthGate` rendering, and future Convex queries/mutations.
- Files: `src/App.jsx`, `src/features/workspace/model/workspace.js`, `src/features/auth/components/AuthGate.jsx`, `convex/schema.js`
- Risk: Regressions in auth gating, schema validation, or sync conflict handling go undetected.
- Priority: High (add Vitest + `convex-test` as backend functions are implemented).

---

*Concerns audit: 2026-12-04*
