# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

LinklyWinkly: a URL shortener with custom slugs, expiring links, password-protected links, and per-link click analytics. Two independent npm projects live in `backend/` (Express + Prisma, plain JS, ESM) and `frontend/` (React 19 + TypeScript + Vite, TailwindCSS v4 + DaisyUI, Recharts). There is no root package.json; run commands inside each folder.

## Commands

Backend (`cd backend`):
- Run server: `node src/server.js` (no `start`/`dev` script; `nodemon src/server.js` works for watch mode)
- Tests: `npm test` (Node's built-in runner: `node --test --experimental-test-module-mocks "tests/**/*.test.js"`)
- Single test file: `node --test --experimental-test-module-mocks tests/getOriginalUrl.test.js`
- Single test by name: add `--test-name-pattern="<regex>"`
- Prisma: `npx prisma migrate dev --name <name>` to change the schema, `npx prisma generate` to regenerate the client (also runs on `npm install` via `postinstall`)

Frontend (`cd frontend`):
- `npm run dev`, `npm run build` (runs `tsc -b` then `vite build`), `npm run lint`, `npm run preview`
- No frontend tests exist.

## Environment

- `backend/.env`: `PORT`, `NODE_ENV`, `CLIENT_URL` (CORS origin; credentials enabled), `DATABASE_URL` (Postgres), `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `JWT_SECRET`
- `frontend/.env`: `VITE_API_URL` (axios baseURL, including `/api`)
- `NODE_ENV=production` switches the refresh cookie to `secure` + `sameSite: "none"` (needed for cross-site deploys). In development it is `lax`.

## Architecture

### Backend layering
`routes/` → `middleware/` → `controllers/` → `services/` → `config/` (the shared `prisma` and `redis` clients). Controllers handle HTTP validation and status codes; services hold the logic and signal failure by throwing `Error`s with specific messages, which controllers map to status codes by matching the message string (e.g. `"Wrong Password"` → 400, `"URL Expired"` → 410). Keep these strings in sync if you change them.

All routes are mounted under `/api` (`/api/auth`, `/api/urls`, `/api/health`).

### Redis (Upstash REST client) has four roles
1. **URL cache**: key `url:<shortUrl>` → `{ id, url, passwordHash }`, TTL 6h, capped at the link's remaining time before `expiresAt`. The cache-hit path in `services/getOriginalUrl.js` skips the DB entirely, so it relies on the TTL cap for expiry. Anything that changes or deletes a URL must also invalidate this key.
2. **Refresh sessions**: key `session:<sha256(refreshToken)>` → userId, 30-day TTL (`services/sessionService.js`). Only the hash is stored.
3. **Rate limiting**: `middleware/rateLimiter.js`, an INCR + EXPIRE fixed window per IP (login, signup, refresh) or per user (create URL; needs `checkAuth` to run first). The limiters **fail open**: if Redis errors, the request is let through.
4. **Pending clicks**: hash `clicks:pending:<urlId>`, field = UTC day `YYYY-MM-DD`, value = clicks not yet saved to Postgres (see Analytics).

The Upstash client serializes/deserializes JSON automatically, so `redis.get` returns objects.

### Auth flow
- Login returns a 15-min JWT access token in the JSON body (`{ userId }` payload) and sets an HTTP-only `refreshToken` cookie (random 32 bytes).
- Protected routes use `middleware/authMiddleware.js` (`checkAuth`), which reads `Authorization: Bearer <token>` and sets `req.user.id`.
- The frontend keeps the access token **in memory only** (a module variable in `frontend/src/api/api.ts` plus React state). On load, `AuthProvider` calls `POST /auth/refresh` to restore the session. The axios response interceptor catches a 401, refreshes once (`_retry` flag), and replays the request; if the refresh fails, it redirects to `/`. `context/setReactComponents.tsx` lets the non-React interceptor update React state.

### Redirect flow (not a server-side 302)
Short links are resolved **on the frontend**: the catch-all route `/:url` renders `pages/RedirectPage.tsx`, which calls `POST /api/urls/:shortLink` (with an optional `{ password }` body). The backend returns JSON `{ passwordProtected, url? }`, and the page navigates the browser itself. The old `GET /:shortLink` server route in `server.js` is commented out. Because `/urls/:shortLink` is a catch-all POST, define new `/api/urls` POST routes before it in `routes/urlRoutes.js`.

### Analytics
`Clicks` stores one row per URL per UTC day (`@@unique([urlId, date])`). A redirect never writes to Postgres: `services/recordClick.js` does one Redis `HINCRBY` on the link's pending-clicks hash. `getOriginalUrl` **awaits** it (deliberately, since commit 5548239: on serverless hosts a fire-and-forget write can be killed after the response), so a Redis failure fails the redirect. Clicks are recorded only after password/expiry checks pass.

Pending clicks reach Postgres when they are read, with no cron or host-specific hook: `getAllUrls` and `getAnalysis` first call `services/flushPendingClicks.js`, which atomically takes each link's hash (`MULTI` HGETALL + DEL, so concurrent flushes can't double count), upserts all its days in one Prisma `$transaction`, and puts the counts back in Redis if that fails. It never throws; a failed flush is logged and retried on the next read. Anything that reports click counts must call it first. Analytics stats (totals, best day, etc.) are computed in the frontend from the raw daily rows returned by `GET /api/urls/:id/analytics`, which checks that the user owns the URL.

### Data model (`backend/prisma/schema.prisma`)
`User` (has a `loginType` enum `EMAIL | GOOGLE`; only email login is implemented) → `Url` (`shortUrl` unique, optional `expiresAt` and bcrypt `passwordHash`) → `Clicks`. Prisma 7 uses the `@prisma/adapter-pg` driver adapter (`config/prisma.js`), and the datasource URL is set in `prisma.config.ts`, not in the schema.

### Deployment
Both apps deploy to Vercel. `frontend/vercel.json` proxies `/api/*` to the backend deployment and rewrites SPA routes (`/dashboard`, `/analytics/*`, `/:url`) to `index.html`. Adding a new top-level frontend route needs a matching rewrite there, and its name added to `RESERVED_SLUGS` in `backend/src/utils/validateInput.js` so no custom short link can shadow it.

## Testing conventions

Backend tests replace dependencies with `mock.module()` from `node:test` (`config/redis.js`, `config/prisma.js`, sibling services) and then `await import()` the module under test. Register mocks before that import, because ESM module mocks must exist before the module loads. Tests need no running Postgres or Redis.

## Benchmarks
Scripts in backend/benchmarks/ run against the deployed backend and the production database and Redis. They add real users, links and clicks. Never run them unless I ask.

## Rules
- Never read or edit .env files.
- Explain the plan before making changes.
- Keep changes small and don't change behaviour unless asked.
- Don't create or change files unless I ask.