# Codebase Structure

**Analysis Date:** 2026-12-04

## Directory Layout

```text
StateSyncWebApp/
├── .env.local                              # Local Clerk & Convex env vars (gitignored)
├── .gitignore                              # Ignores node_modules, dist, *.local, editor files
├── AGENTS.md                               # Convex AI instructions (points to guidelines.md)
├── CLAUDE.md                               # Mirror of AGENTS.md for Claude Code
├── README.md                               # Default Vite React template README
├── eslint.config.js                        # Flat ESLint configuration for JS/JSX
├── index.html                              # HTML entry point mounting #root
├── package.json                            # Project manifest & scripts
├── package-lock.json                       # npm dependency lockfile
├── vite.config.js                          # Vite build configuration
├── convex/                                 # Convex backend definitions & generated API
│   ├── README.md                           # Convex folder guide
│   ├── auth.config.ts                      # Clerk JWT provider configuration
│   ├── convex.config.ts                    # Convex app & @convex-dev/auth component setup
│   ├── schema.js                           # Database schema (users, workspaces)
│   ├── tsconfig.json                       # TypeScript config for Convex files
│   └── _generated/                         # Auto-generated Convex API, server, dataModel, AI guides
│       ├── ai/guidelines.md                # Convex best-practice rules (v^1.44.0+)
│       ├── api.d.ts / api.js
│       ├── dataModel.d.ts
│       └── server.d.ts / server.js
├── public/                                 # Static assets served at /
│   ├── favicon.svg
│   └── icons.svg
└── src/                                    # Frontend React application
    ├── App.css                             # ResumeDesk workspace styles
    ├── App.jsx                             # Main workspace UI component (local state)
    ├── index.css                           # Base Vite template CSS & CSS variables
    ├── main.jsx                            # React root + ClerkProvider + ConvexProviderWithClerk
    ├── app/                                # Empty scaffold directory for app-level wiring
    ├── assets/                             # Template image/SVG assets
    └── features/                           # Feature-sliced frontend modules
        ├── auth/
        │   └── components/
        │       └── AuthGate.jsx            # Clerk sign-in gate component
        └── workspace/
            ├── api/                        # Empty scaffold for Convex query/mutation wrappers
            ├── components/                 # Empty scaffold for workspace UI components
            ├── hooks/                      # Empty scaffold for workspace React hooks
            ├── model/
            │   └── workspace.js            # Default workspace object factory
            ├── pages/                      # Empty scaffold for workspace route/page views
            └── styles/                     # Empty scaffold for feature styles
```

## Directory Purposes

**`src/features/auth/`:**
- Purpose: Authentication UI and session gating
- Contains: React components wrapping Clerk auth
- Key files: `src/features/auth/components/AuthGate.jsx`

**`src/features/workspace/`:**
- Purpose: Workspace domain logic, state sync hooks, and UI components
- Contains: Domain factory (`model/workspace.js`) and empty feature sub-folders (`api/`, `components/`, `hooks/`, `pages/`, `styles/`)
- Key files: `src/features/workspace/model/workspace.js`

**`convex/`:**
- Purpose: Convex database schema, auth config, component registration, and backend functions
- Contains: Schema, app/auth configs, TypeScript config, and generated bindings
- Key files: `convex/schema.js`, `convex/auth.config.ts`, `convex/convex.config.ts`, `convex/tsconfig.json`

## Key File Locations

**Entry Points:**
- `index.html`: Loads `/src/main.jsx`
- `src/main.jsx`: Initializes `ConvexReactClient`, `ClerkProvider`, `ConvexProviderWithClerk`, and renders `src/App.jsx`

**Configuration:**
- `package.json`: Scripts (`dev`, `build`, `lint`, `preview`) and dependencies
- `vite.config.js`: Vite + React plugin
- `eslint.config.js`: ESLint flat config
- `convex/tsconfig.json`: TypeScript configuration for `convex/`
- `convex/auth.config.ts`: Clerk JWT provider configuration
- `convex/convex.config.ts`: Convex app component mounting

**Core Logic:**
- `src/App.jsx`: Workspace task checklist and project notes UI
- `src/features/workspace/model/workspace.js`: `createDefaultWorkspace()` factory
- `src/features/auth/components/AuthGate.jsx`: `AuthGate` wrapper component
- `convex/schema.js`: `users` and `workspaces` table schemas

**Testing:**
- Not detected (no test directory or test files present)

## Naming Conventions

**Files:**
- React components: `PascalCase.jsx` (e.g., `src/App.jsx`, `src/features/auth/components/AuthGate.jsx`)
- Non-component JS modules: `camelCase.js` (e.g., `src/features/workspace/model/workspace.js`, `convex/schema.js`)
- Config files: `<name>.config.<js|ts>` (e.g., `vite.config.js`, `eslint.config.js`, `convex/auth.config.ts`, `convex/convex.config.ts`)

**Directories:**
- Lowercase feature names and layer folders (`src/features/workspace/{api,components,hooks,model,pages,styles}`)

## Where to Add New Code

**New Feature:**
- Primary code: `src/features/<feature-name>/{api,components,hooks,model,pages,styles}/`
- Backend functions: `convex/<feature>.ts` (or `convex/<feature>.js`) exporting `query`, `mutation`, `action` from `./_generated/server`
- Tests: Co-located in `convex/*.test.ts` (for Convex functions per `convex/_generated/ai/guidelines.md`) and `src/features/<feature-name>/`

**New Component/Module:**
- Workspace UI components: `src/features/workspace/components/`
- Workspace Convex wrappers/hooks: `src/features/workspace/api/` and `src/features/workspace/hooks/`

**Utilities:**
- Shared domain models/helpers: `src/features/<feature>/model/` or `src/app/`

## Special Directories

**`convex/_generated/`:**
- Purpose: Auto-generated typed `api`, `internal`, `server`, `dataModel`, and `ai/guidelines.md`
- Generated: Yes (by `npx convex dev` / `npx convex codegen`)
- Committed: Typically committed in Convex projects (excluded from `convex/tsconfig.json` `exclude`, included in ESLint unless ignored)

**`node_modules/` & `dist/`:**
- Purpose: Installed dependencies and production Vite build output
- Generated: Yes
- Committed: No (`.gitignore`)

---

*Structure analysis: 2026-12-04*
