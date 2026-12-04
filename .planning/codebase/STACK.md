# Technology Stack

**Analysis Date:** 2026-12-04

## Languages

**Primary:**
- JavaScript (ESM, JSX) - Frontend React components and model (`src/main.jsx`, `src/App.jsx`, `src/features/auth/components/AuthGate.jsx`, `src/features/workspace/model/workspace.js`), Convex schema (`convex/schema.js`), and build/lint configs (`vite.config.js`, `eslint.config.js`)
- TypeScript - Convex backend configuration (`convex/auth.config.ts`, `convex/convex.config.ts`) checked by `convex/tsconfig.json`

**Secondary:**
- CSS - Plain CSS with custom properties and media queries (`src/index.css`, `src/App.css`)
- HTML5 - Single-page app shell (`index.html`)

## Runtime

**Environment:**
- Node.js `v26.14.0` (managed via `nvm`; Convex CLI requires `>= v22.0`)
- Browser ESNext runtime via Vite dev/build pipeline
- Convex isolate runtime for backend configuration and functions (`convex/`)

**Package Manager:**
- npm `11.21.3`
- Lockfile: `package-lock.json` present

## Frameworks

**Core:**
- React `^19.3.1` (`react`, `react-dom` in `package.json`) - UI rendering (`src/main.jsx`, `src/App.jsx`)
- Convex `^1.48.0` (`convex` in `package.json`) - Reactive backend, database schema, and generated client/server bindings (`convex/_generated/`)
- `@convex-dev/auth` `^2.1.0` (in `package.json`) - Auth component mounted in `convex/convex.config.ts`
- `@clerk/react` `6.19.7` (present in `node_modules/@clerk/react`; imported in `src/main.jsx` and `src/features/auth/components/AuthGate.jsx`, not yet declared in `package.json`)

**Testing:**
- Not detected (no test runner or assertion library configured in `package.json`)

**Build/Dev:**
- Vite `^8.4.0` with `@vitejs/plugin-react` `^6.3.0` (`vite.config.js`) - Dev server and production bundling (`npm run dev`, `npm run build`, `npm run preview`)
- ESLint `^10.15.0` (`eslint.config.js`) - Linting for `**/*.{js,jsx}` using `@eslint/js` `^10.0.1`, `eslint-plugin-react-hooks` `^7.1.1`, `eslint-plugin-react-refresh` `^0.5.8`, and `globals` `^17.14.0`

## Key Dependencies

**Critical:**
- `convex` `^1.48.0` - Backend database, auth integration (`convex/react`, `convex/react-clerk`, `convex/server`, `convex/values`), and CLI codegen
- `react` `^19.3.1` & `react-dom` `^19.3.1` - Application UI runtime
- `@clerk/react` `6.19.7` (installed in `node_modules`, missing from `package.json`) - Client authentication provider (`ClerkProvider`, `useAuth`, `SignIn`)

**Infrastructure:**
- `@types/node` `^26.6.11` (`devDependencies` in `package.json`) - Node type definitions for `process` in `convex/auth.config.ts`
- `@types/react` `^19.3.0` & `@types/react-dom` `^19.3.0` (`devDependencies` in `package.json`) - React type definitions

## Configuration

**Environment:**
- `.env.local` present (ignored by `.gitignore` via `*.local`)
- Client requires `VITE_CLERK_PUBLISHABLE_KEY` and `VITE_CONVEX_URL` (`src/main.jsx`)
- Convex backend auth expects `CLERK_FRONTEND_API_URL` (`convex/auth.config.ts`)

**Build:**
- `vite.config.js` - Minimal Vite config enabling `@vitejs/plugin-react`
- `eslint.config.js` - Flat ESLint config ignoring `dist`
- `convex/tsconfig.json` - Strict TypeScript config (`target: "ESNext"`, `module: "ESNext"`, `moduleResolution: "Bundler"`, `allowJs: true`, `types: ["node"]`, excluding `./_generated`)

## Platform Requirements

**Development:**
- Node.js `>= 22.0` (required by `convex` CLI; currently `v26.14.0`)
- Active Convex deployment configured in `.env.local` and Clerk application keys

**Production:**
- Static frontend bundle (`dist/` from `npm run build`) + Convex cloud deployment

---

*Stack analysis: 2026-12-04*
