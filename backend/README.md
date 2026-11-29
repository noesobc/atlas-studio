# Atlas Studio API

NestJS + Prisma + SQL Server, with Swagger (OpenAPI) to document and try the API.

- Phase 1: structure and health check.
- Phase 2: database schema and initial migration.
- Phase 3: authentication and accounts.

There are no trip endpoints yet.

## Requirements

- Node.js 24 (npm 12).
- SQL Server reachable over TCP (SQL Server Express locally: `localhost:1433`, database `AtlasStudio`, login `atlas_app` with `db_owner` and `dbcreator`).

## Getting started

Dependencies are installed once, from the **repository root** (npm workspaces: `frontend`, `backend`, `packages/domain`):

```bash
npm install                 # in the repository root
cd backend
cp .env.example .env        # then set the password of atlas_app and a JWT_SECRET
npm run prisma:deploy       # creates the tables (applies prisma/migrations)
npm run start:dev           # http://localhost:3000/api, reloads on changes
```

| Script | What it does |
| --- | --- |
| `npm run start:dev` | Builds the shared domain, generates the Prisma client and starts the API in watch mode |
| `npm run build` | Same build steps once, output in `dist/` |
| `npm start` | Runs the built API (`node dist/main.js`) |
| `npm run test:e2e` | End-to-end tests against the separate test database (see below) |
| `npm run prisma:generate` | Regenerates the Prisma client after editing `prisma/schema.prisma` |
| `npm run prisma:migrate` | Development: creates a migration from the schema changes and applies it (`prisma migrate dev`, uses a temporary shadow database, so the login needs `dbcreator`) |
| `npm run prisma:deploy` | Applies pending migrations without creating new ones (`prisma migrate deploy`) |

## Configuration (`.env`)

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | (required) | `sqlserver://localhost:1433;database=AtlasStudio;user=atlas_app;password=…;trustServerCertificate=true` |
| `JWT_SECRET` | (required) | Random string of at least 32 characters that signs the access tokens. Generate one with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `JWT_EXPIRES_IN` | `7d` | Token lifetime: seconds, or a number with a unit (`15m`, `12h`, `7d`) |
| `PORT` | `3000` | HTTP port |
| `CORS_ORIGIN` | `http://localhost:4200` | Origins allowed to call the API (comma-separated) |
| `DATABASE_URL_TEST` | `DATABASE_URL` with `_Test` appended to the database | Database for the e2e tests |

- `.env` is ignored by git; `.env.example` is the template.
- Variables already set in the environment take precedence over the file.
- The API refuses to start without `DATABASE_URL`, or with a missing or placeholder `JWT_SECRET`.

## Authentication

- **Getting a token.** `POST /api/auth/register` and `POST /api/auth/login` return a JWT (`accessToken`, HS256, signed with `JWT_SECRET`, lasting `JWT_EXPIRES_IN`). Send it as `Authorization: Bearer <token>`.
- **The global guard.**
  - Every route requires the token except register, login and health. Routes opt out with `@Public()`.
  - The guard also checks that the account still exists and is active, so deleting or deactivating an account ends its sessions.
- **Passwords.**
  - Hashed on the server with PBKDF2-HMAC-SHA256 from `node:crypto`: 600,000 iterations, a random 16-byte salt and a 32-byte key.
  - Stored in the `password*` columns of `User`, and compared in constant time (`timingSafeEqual`).
  - The format is the same as the frontend's local accounts (shared constants in `@atlas/domain`).
- **Sign-in errors.** A wrong password and an unknown email get the same `401 invalidCredentials`, and both take the time of a full hash.
- **Deactivated accounts.** Signing in again reactivates a deactivated account (`reactivated: true` in the response).
- **In Swagger.** Sign in with `POST /api/auth/login`, copy `accessToken`, press **Authorize** and paste it. The token is kept across page reloads.

### Errors

Every error has the same shape: `{ statusCode, code, message, errors? }`. `code` is stable and matches the frontend's `auth.errors.<code>` keys:

| Status | `code` |
| --- | --- |
| 400 | `nameRequired`, `invalidEmail`, `weakPassword`, `validation` (with every problem in `errors`) |
| 401 | `invalidCredentials` (sign-in), `notSignedIn` (missing, invalid or expired token, or account deleted or deactivated) |
| 403 | `wrongPassword` (the current password asked again is wrong) |
| 404 | `tripNotFound` |
| 409 | `emailTaken` |

## Endpoints

| Method and path | Token | What it does |
| --- | --- | --- |
| `POST /api/auth/register` | no | Creates an account `{ name, email, password }` and returns `{ accessToken, tokenType, expiresIn, user, reactivated }` |
| `POST /api/auth/login` | no | Signs in `{ email, password }`; same response |
| `GET /api/auth/me` | yes | The signed-in user |
| `GET /api/users/me` | yes | Your profile `{ id, email, name, avatar?, createdAt }` |
| `PATCH /api/users/me` | yes | Edits `{ name?, email?, avatar? }`; `avatar: null` removes the photo |
| `PUT /api/users/me/password` | yes | `{ currentPassword, newPassword }` |
| `POST /api/users/me/deactivate` | yes | `{ password }`; the account is paused until the next sign-in |
| `DELETE /api/users/me` | yes | `{ password }`; deletes the account, its preferences and its trips in cascade |
| `GET /api/users/me/preferences` | yes | `{ currentTripId, rates, sidebarCollapsed }` (defaults until saved) |
| `PUT /api/users/me/preferences` | yes | Saves them; `currentTripId` must be one of your trips, `rates` has one positive rate per currency or is `null` |
| `GET /api/health` | no | `200 {"status":"ok","database":"up"}` or `503` when SQL Server does not answer |

- Swagger UI: `http://localhost:3000/api/docs` (OpenAPI JSON at `/api/docs-json`).
- Request bodies are validated against their DTO classes (class-validator), and unknown fields are rejected.
- JSON bodies can be up to 5 MB, because photos travel as data URLs.

## Database

Twelve tables mapped from `@atlas/domain`: User, Preferences, Trip, Scenario, Destination, Stay, ItineraryItem, AlternativeGroup, Alternative, Reservation, Payment and Task. Diagram and design decisions: [docs/diagrams/er.md](../docs/diagrams/er.md).

- Composition deletes in cascade, so deleting a trip or an account removes everything in it. Other references are `NO ACTION` foreign keys, because SQL Server forbids several cascade paths to one table.
- Reservation and Payment belong to the trip.
- Value objects (Money, GeoPoint, Budget…) are columns.
- Expense is derived and not stored.
- `prisma/migrations/*_init/migration.sql` ends with two CHECK constraints added by hand: a comparison or booking targets exactly one plan or stay. When Prisma cannot express something, keep the hand-written SQL at the end of the migration.

## End-to-end tests

`npm run test:e2e` runs `scripts/e2e.mjs`:

1. **Picks the test database:** `DATABASE_URL_TEST`, or the `DATABASE_URL` database with `_Test` appended (`AtlasStudio_Test`). It refuses to run if the name does not end in `_Test`, so the development database is never touched.
2. **Prepares it:** applies the migrations, creating the database the first time, then builds the tests (`tsconfig.e2e.json` → `dist-e2e/`).
3. **Runs them** with Node's test runner (`node:test` + `fetch`), against the real app on a free port. Each test file starts by emptying the test database. The tests use their own JWT secret.

`test/auth.e2e-spec.ts` covers:

- registration: hashing, duplicate email, error codes;
- sign-in: same error for an unknown email and a wrong password, reactivation;
- tokens: missing, malformed, another secret, `alg: none`, expired, deleted user.

`test/users.e2e-spec.ts` covers:

- the profile, password changes, preferences and password confirmation;
- isolation between users: each token reaches only its own data, and deleting an account removes its trips and nobody else's.

## Structure

```
backend/
  prisma/schema.prisma     data model (SQL Server)
  prisma/migrations/       SQL migrations, applied in order
  prisma.config.ts         Prisma CLI configuration (reads DATABASE_URL)
  scripts/e2e.mjs          e2e runner (test database, migrations, node --test)
  src/
    main.ts                bootstrap
    app.setup.ts           /api prefix, CORS, body size, validation, Swagger (shared with the tests)
    app.module.ts
    config.ts              environment settings, checked at startup
    env.ts                 loads .env with Node's built-in loader
    common/                error shape (ApiErrorDto, codes) and the validation pipe
    auth/                  register, login, me; JWT guard (global), @Public(), @CurrentUser(), PBKDF2 hashing
    users/                 /users/me: profile, password, deactivate, delete, preferences
    prisma/                PrismaService (Prisma client with the mssql driver adapter), global module
    health/                GET /api/health
    generated/prisma/      generated Prisma client (ignored by git)
  test/                    e2e tests
```

## Shared domain

The entities and business rules live in `packages/domain` (`@atlas/domain`), used by both the frontend and this API, so they are written and tested once.

- **Account rules:** email normalization and format, the minimum password length and the PBKDF2 parameters come from there too.
- **How the API uses it:** it imports the built package (`packages/domain/dist`, built by `npm run build` and `start:dev`).
- **Texts on the server:** they come out as their translation keys and formatting uses en-US, until the API plugs in its own translations with `configureDomainI18n`.
