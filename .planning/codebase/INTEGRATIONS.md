# External Integrations

**Analysis Date:** 2026-12-04

## APIs & External Services

**Backend-as-a-Service (BaaS):**
- Convex - Real-time database, serverless functions, and client sync
  - SDK/Client: `convex/react` (`ConvexReactClient`), `convex/react-clerk` (`ConvexProviderWithClerk`), `convex/server`, `convex/values`
  - Auth/Connection: `VITE_CONVEX_URL` (client in `src/main.jsx`), `CONVEX_DEPLOYMENT` (Convex CLI)

**Authentication:**
- Clerk - User identity, session tokens, and hosted sign-in UI
  - SDK/Client: `@clerk/react` (`ClerkProvider`, `useAuth` in `src/main.jsx`; `SignIn`, `useAuth` in `src/features/auth/components/AuthGate.jsx`)
  - Auth: `VITE_CLERK_PUBLISHABLE_KEY` (client in `src/main.jsx`), `CLERK_FRONTEND_API_URL` (Convex JWT provider domain in `convex/auth.config.ts`)

## Data Storage

**Databases:**
- Convex Document Database (`convex/schema.js`)
  - Connection: `ConvexReactClient(import.meta.env.VITE_CONVEX_URL)` in `src/main.jsx`
  - Client: Convex generated server/client bindings in `convex/_generated/`
  - Tables defined: `users` (empty document definition) and `workspaces` (indexed by `by_owner_and_workspace` on `["ownerId", "workspaceId"]`)

**File Storage:**
- Not detected (no Convex file storage APIs used)

**Caching:**
- None beyond Convex client reactive cache (not yet wired to queries in `src/App.jsx`)

## Authentication & Identity

**Auth Provider:**
- Clerk + Convex JWT verification (active in client bootstrap and backend auth config)
  - Client implementation: `ClerkProvider` wraps `ConvexProviderWithClerk` in `src/main.jsx`; `src/features/auth/components/AuthGate.jsx` provides a sign-in gate component (not yet rendered by `src/App.jsx`)
  - Backend JWT config: `convex/auth.config.ts` registers Clerk issuer `process.env.CLERK_FRONTEND_API_URL!` with `applicationID: "convex"`
- `@convex-dev/auth` (`convex/convex.config.ts`)
  - Implementation: `auth`, `authPassword`, and `authUsername` components are mounted via `app.use(...)` in `convex/convex.config.ts`, though no `@convex-dev/auth` client provider or routes are wired in `src/` or `convex/`

## Monitoring & Observability

**Error Tracking:**
- None detected

**Logs:**
- None detected (standard runtime errors only, e.g., missing env error thrown in `src/main.jsx`)

## CI/CD & Deployment

**Hosting:**
- Frontend: Vite static build (`npm run build` -> `dist/`)
- Backend: Convex cloud deployment

**CI Pipeline:**
- None detected (no `.github/workflows/` or CI config files)

## Environment Configuration

**Required env vars:**
- `VITE_CONVEX_URL` - Convex deployment URL for `ConvexReactClient` (`src/main.jsx`)
- `VITE_CLERK_PUBLISHABLE_KEY` - Clerk publishable key for `ClerkProvider` (`src/main.jsx`)
- `CLERK_FRONTEND_API_URL` - Clerk JWT issuer domain for `convex/auth.config.ts` (must also be set in Convex deployment environment variables)
- `CONVEX_DEPLOYMENT` / `VITE_CONVEX_SITE_URL` - Convex CLI and site URL settings

**Secrets location:**
- `.env.local` (excluded from git via `*.local` in `.gitignore`) and Convex deployment environment variables

## Webhooks & Callbacks

**Incoming:**
- None detected (no `convex/http.ts` router defined)

**Outgoing:**
- None detected

---

*Integration audit: 2026-12-04*
