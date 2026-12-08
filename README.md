# FormFlow — StateSync Web App

FormFlow is a local-first form builder and respondent workspace built with React, Vite, Clerk, Convex, IndexedDB, and a Service Worker app shell.

## Architecture Overview

- **Frontend (`src/app/`, `src/features/`):** Feature-sliced React + Vite application with Nyxhora-inspired shared UI primitives in `src/shared/ui/`.
- **Local-First Persistence (`src/shared/storage/indexedDb.js`):** Stores forms, response drafts, action history, device-specific UI state (caret/selection), and the offline FIFO sync queue in IndexedDB.
- **Sync Engine (`src/shared/sync/syncQueue.js`):** Assigns unique `operationId`s and `baseRevision`s to queued edits, replays them in order when online, and detects stale-revision conflicts without silent overwrites.
- **Offline App Shell (`public/sw.js`, `public/manifest.webmanifest`):** Caches the application shell and static assets so refreshes or closed-tab reopens work offline.
- **Backend (`convex/`):** Validated schema (`convex/schema.ts`) and ownership-enforced queries/mutations (`convex/forms.ts`, `convex/responses.ts`, `convex/resumeState.ts`) authenticated via Clerk (`convex/auth.config.ts`).

## Environment Variables

Configure these environment variable **names** (never commit values):

- **`.env.local` (Vite + Convex CLI):**
  - `CONVEX_DEPLOYMENT`
  - `VITE_CONVEX_URL`
  - `VITE_CONVEX_SITE_URL`
  - `VITE_CLERK_PUBLISHABLE_KEY`
- **Convex Deployment Environment:**
  - `CLERK_FRONTEND_API_URL`

## Local Development

1. Start Convex dev sync (requires Node.js `>= 22.0`):

   ```zsh
   npx convex dev
   ```

2. In a second terminal, start the Vite dev server:

   ```zsh
   npm run dev
   ```

3. To test full offline Service Worker app-shell caching across reloads/reopens:

   ```zsh
   npm run build
   npm run preview
   ```

## Checks

```zsh
npm run lint
tsc -p convex/tsconfig.json --noEmit
npm run build
```

## Deployment

1. **Deploy Convex backend:**

   ```zsh
   npx convex deploy
   ```

   Ensure `CLERK_FRONTEND_API_URL` is configured in the production Convex deployment environment variables.

2. **Deploy frontend (`dist/`):**
   Build with `npm run build` and deploy `dist/` to your static host (Vercel, Netlify, Cloudflare Pages) with `VITE_CONVEX_URL` and `VITE_CLERK_PUBLISHABLE_KEY` configured.
