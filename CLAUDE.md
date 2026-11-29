# Atlas Studio

## Language

- Everything committed to Git is in English: files, documentation, diagrams, code comments and commit messages.
- Exceptions: the app's translation files (`frontend/src/assets/i18n/es.json`, `ro.json`), tests that check those translations, and data that must match text already stored by users (e.g. the legacy sample names in `frontend/src/app/data/seed.ts`).
- Talk to the user in Spanish.

## Repository

- npm workspace: run `npm install` once in the root; each app's scripts run inside its own folder.
- `frontend/`: Angular app (`npm start`, `npm test`).
- `backend/`: NestJS API (`npm run start:dev`).
  - Phase 1 done: structure, Prisma, Swagger at /api/docs and GET /api/health.
  - Phase 2 done: schema and initial migration (`backend/prisma/`, diagram in `docs/diagrams/er.md`). Cascades only along composition; every other reference is a NO ACTION foreign key.
  - Phase 3 done: JWT auth (register, login, me; global guard, @Public() opts out) and /users/me (profile, password, deactivate, delete, preferences). Errors carry a stable `code` matching the frontend's `auth.errors.*`.
  - e2e tests: `npm run test:e2e` in `backend/`, only against a `*_Test` database (AtlasStudio_Test).
  - Phase 4 done: /api/trips, /scenarios, /plans and /expenses, mirroring the frontend repositories; ownership (404 otherwise), the booking rules of @atlas/domain (removeBookings=true to delete bookings, locked booked option, duplicate via POST …/duplicate without bookings), dependents deleted first inside one transaction. Changing the password ends older sessions (User.passwordChangedAt vs token iat).
  - Clients must save what a record points at first (backend/README.md, "Write order for clients").
  - The dev database may contain `sysdiagrams` (SSMS): never accept `prisma migrate dev`'s reset; use `migrate diff` + `migrate deploy`.
- `packages/domain/` (`@atlas/domain`): shared entities and rules.
  - The frontend compiles `src/` (path alias in `frontend/tsconfig.json`); the backend uses `dist/` (CommonJS).
  - Texts and locale come in through `configureDomainI18n`; the frontend plugs in Transloco in `core/i18n/locale.ts`.

## Backend (decided; phases 1 to 4 implemented)

- **Stack:** NestJS + Prisma + SQL Server, with Swagger (OpenAPI) to document and try the API. All TypeScript; reuse the rules and tests of `packages/domain/` on the server.
- The repositories in `frontend/src/app/data/repositories.ts` will get HTTP implementations against that API.
- **Storage per account:**
  - Demo account: keeps using IndexedDB and the seed, only in the development build, as now.
  - Every other account: everything is read and saved in SQL Server through the API; nothing in IndexedDB.
  - The repository implementation is chosen at sign-in depending on the account, not fixed in `frontend/src/app/app.config.ts`.
- Production has no demo account, so only the API is used.

### Step 1: choose the repositories per account (frontend)

Today the repositories are registered once in `provideIndexedDbRepositories()` and kept when created (`TripSync`, `AccountDangerDialog`, `LocalAuthService`), and `AuthService` is fixed to `LocalAuthService`. Before writing the backend:

1. **Repository selector:** a service holds the active set (local or API) and switches it at sign-in and sign-out. `TripSync` and the dialog ask it for the repository on every call instead of keeping one from creation. The interfaces in `frontend/src/app/data/repositories.ts` do not change.
2. **Pending writes tied to their account:** each write in the `TripSync` queue remembers which storage it was meant for, so failed writes never end up in the next account after signing out.
3. **`AuthService` that dispatches:** in development, `demo@atlas.studio` goes to `LocalAuthService`; everything else goes to an HTTP implementation. The saved session records its kind, so it is restored with the right implementation.
4. **IndexedDB only in development:** local storage is registered from `frontend/src/environments/environment.development.ts`, like the demo, so production only uses the API and ships no IndexedDB code. `frontend/scripts/check-bundle-demo.mjs` checks it with one more marker.
5. **Account deletion on the server:** with the API, deleting the account deletes its trips and preferences on the server; the dialog only deletes them in the browser for the local account.

Tests keep registering local storage, as now.
