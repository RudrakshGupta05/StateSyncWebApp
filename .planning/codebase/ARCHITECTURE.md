<!-- refreshed: 2026-12-04 -->
# Architecture

**Analysis Date:** 2026-12-04

## System Overview

```text
┌─────────────────────────────────────────────────────────────┐
│                   Browser SPA (Vite + React)                 │
├──────────────────┬──────────────────┬───────────────────────┤
│   Entry/Auth     │   Workspace UI   │   Domain Model        │
│  `src/main.jsx`  │  `src/App.jsx`   │ `src/features/        │
│  `AuthGate.jsx`  │                  │  workspace/model/     │
│                  │                  │  workspace.js`        │
└────────┬─────────┴────────┬─────────┴──────────┬────────────┘
         │                  │ (planned sync;     │
         │ Clerk JWT        │  currently local   │
         ▼                  │  useState only)    ▼
┌─────────────────────────────────────────────────────────────┐
│                 Convex Backend (`convex/`)                   │
│   `convex/auth.config.ts`, `convex/convex.config.ts`,       │
│   `convex/schema.js`, `convex/_generated/*`                 │
└─────────────────────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────┐
│              Convex Document Database Tables                 │
│           `users`, `workspaces` (`convex/schema.js`)         │
└─────────────────────────────────────────────────────────────┘
```

## Component Responsibilities

| Component | Responsibility | File |
|-----------|----------------|------|
| App Bootstrap | Validates env vars, mounts `ClerkProvider` and `ConvexProviderWithClerk` | `src/main.jsx` |
| Auth Gate | Blocks unauthenticated users with Clerk `<SignIn routing="hash" />` | `src/features/auth/components/AuthGate.jsx` |
| Workspace Shell | Renders "ResumeDesk" task list and notes panel using local React state | `src/App.jsx` |
| Workspace Model | Defines default workspace factory (`createDefaultWorkspace`) | `src/features/workspace/model/workspace.js` |
| Convex Schema | Defines `users` and `workspaces` tables + index `by_owner_and_workspace` | `convex/schema.js` |
| Convex Auth Config | Configures Clerk JWT provider with `applicationID: "convex"` | `convex/auth.config.ts` |
| Convex App Config | Mounts `@convex-dev/auth` (`auth`, `authPassword`, `authUsername`) | `convex/convex.config.ts` |

## Pattern Overview

**Overall:** Early-stage feature-sliced React SPA paired with a Convex backend schema (authentication and persistence scaffolding exist independently and are not yet connected in `src/App.jsx`).

**Key Characteristics:**
- Feature-based frontend directories under `src/features/` (`auth/` and `workspace/` with `api/`, `components/`, `hooks/`, `model/`, `pages/`, `styles/`).
- Provider composition at the root (`src/main.jsx`) wrapping React in `StrictMode` -> `ClerkProvider` -> `ConvexProviderWithClerk`.
- Backend-first Convex schema (`convex/schema.js`) using `defineSchema` / `defineTable` with composite indexing (`by_owner_and_workspace`).

## Layers

**Presentation & Entry Layer:**
- Purpose: Bootstrap providers, style tokens, and render the workspace UI
- Location: `index.html`, `src/main.jsx`, `src/App.jsx`, `src/App.css`, `src/index.css`
- Contains: React root mount, Clerk/Convex providers, local task/notes UI
- Depends on: `react`, `react-dom`, `@clerk/react`, `convex/react`, `convex/react-clerk`
- Used by: Browser entry (`index.html`)

**Feature Modules:**
- Purpose: Isolate domain features (`auth`, `workspace`) with sub-layers for API, components, hooks, models, pages, and styles
- Location: `src/features/auth/`, `src/features/workspace/`
- Contains: `AuthGate.jsx` and `workspace.js` (remaining subdirectories are currently empty placeholders)
- Depends on: `@clerk/react` (in `AuthGate.jsx`)
- Used by: Intended to be composed by `src/App.jsx` / `src/main.jsx`

**Backend / Data Layer:**
- Purpose: Schema, auth configuration, component mounting, and generated client/server types
- Location: `convex/`
- Contains: `schema.js`, `auth.config.ts`, `convex.config.ts`, `_generated/`
- Depends on: `convex/server`, `convex/values`, `@convex-dev/auth`
- Used by: Convex CLI (`npx convex dev`) and future `src/features/workspace/api/` hooks/calls

## Data Flow

### Current UI Flow (Local-Only)

1. `index.html` loads `src/main.jsx`.
2. `src/main.jsx` validates `VITE_CLERK_PUBLISHABLE_KEY` and `VITE_CONVEX_URL`, creates `ConvexReactClient`, and renders `<App />` inside `ClerkProvider` and `ConvexProviderWithClerk` (`src/main.jsx:18-25`).
3. `src/App.jsx` initializes `tasks`, `activeTaskId`, and `notes` via `useState` (`src/App.jsx:11-15`) and updates state strictly in-memory on user interaction (`src/App.jsx:19-82`).

### Target Auth + Workspace Sync Flow (Partially Scaffolded)

1. `AuthGate` (`src/features/auth/components/AuthGate.jsx:3-25`) gates children behind `useAuth()` (`isLoaded`, `isSignedIn`) and Clerk's `<SignIn routing="hash" />`.
2. `convex/auth.config.ts` validates incoming Clerk JWTs against `CLERK_FRONTEND_API_URL` (`applicationID: "convex"`).
3. `convex/schema.js` stores per-user workspaces keyed by `ownerId` (`v.id("users")`) and `workspaceId` (`v.string()`) via index `by_owner_and_workspace`.

**State Management:**
- Currently local React `useState` in `src/App.jsx`. No Convex `useQuery` or `useMutation` calls are implemented yet.

## Key Abstractions

**Workspace Document:**
- Purpose: Represents a user's active project workspace (`workflow`, `tasks`, `draft.notes`, `ui`, `version`, `updatedAt`)
- Examples: `convex/schema.js:6-36`, `src/features/workspace/model/workspace.js:1-47`
- Pattern: Schema-validated Convex document with optimistic version field (`version: v.number()`) and client-side factory helper

## Entry Points

**Web Application:**
- Location: `index.html` -> `src/main.jsx`
- Triggers: Browser page load / Vite dev server (`npm run dev`)
- Responsibilities: Env validation, provider setup, React root hydration

**Convex Backend:**
- Location: `convex/convex.config.ts`, `convex/auth.config.ts`, `convex/schema.js`
- Triggers: `npx convex dev` / `npx convex deploy`
- Responsibilities: Component registration, JWT auth config, schema deployment, `_generated/` codegen

## Architectural Constraints

- **Convex Runtime Isolation:** Files in `convex/` run in Convex's V8 isolate runtime unless marked `"use node";` (`convex/_generated/ai/guidelines.md`). `auth.config.ts`, `convex.config.ts`, and `schema.js` must remain isolate-compatible.
- **No Circular Schema Imports:** Convex functions must import schema types from `./_generated/dataModel` and validators from `convex/values` or `./schema`, never from `_generated` for schema itself (`convex/_generated/ai/guidelines.md`).
- **Environment Variable Coupling:** `src/main.jsx` throws synchronously at module evaluation if `VITE_CLERK_PUBLISHABLE_KEY` or `VITE_CONVEX_URL` is missing.

## Anti-Patterns

### Mixing Two Auth Frameworks Without Separation

**What happens:** `convex/convex.config.ts` mounts `@convex-dev/auth` components (`auth`, `authPassword`, `authUsername`), while `src/main.jsx`, `src/features/auth/components/AuthGate.jsx`, and `convex/auth.config.ts` configure Clerk.
**Why it's wrong:** Running two competing auth configurations causes confusion over token issuers, `users` table ownership, and which provider owns `ctx.auth.getUserIdentity()`.
**Do this instead:** Choose either Clerk (`ConvexProviderWithClerk` + `convex/auth.config.ts`) or `@convex-dev/auth` (`convex/convex.config.ts` + `@convex-dev/auth/react`) and remove the unused setup.

### Importing `src/index.css` When `src/App.css` Defines Competing Global `body` Styles

**What happens:** `src/main.jsx` imports `src/index.css` and `src/App.jsx` imports `src/App.css`, both defining `body { margin: 0; }` and Vite-template dark/light `#root` rules in `src/index.css` alongside ResumeDesk styles in `src/App.css`.
**Why it's wrong:** Leftover Vite starter rules (`#root { text-align: center; border-inline: 1px solid ... }` and dark-mode `:root` variables in `src/index.css`) can leak into or override application layout styles.
**Do this instead:** Consolidate base tokens and resets into `src/index.css` or remove unused template rules from `src/index.css`.

## Error Handling

**Strategy:** Minimal fail-fast on missing startup configuration (`src/main.jsx:12-14`).

**Patterns:**
- Synchronous startup check in `src/main.jsx` throws `Error("Missing Clerk or Convex settings in .env.local")`.
- Loading/unauthenticated fallback branches in `src/features/auth/components/AuthGate.jsx:6-22`.

## Cross-Cutting Concerns

**Logging:** None implemented.
**Validation:** Convex schema validation in `convex/schema.js` using `convex/values` (`v.*`).
**Authentication:** Clerk (`@clerk/react` + `convex/auth.config.ts`) and scaffolded `@convex-dev/auth` (`convex/convex.config.ts`), not yet enforced in `src/App.jsx` or any Convex functions.

---

*Architecture analysis: 2026-12-04*
