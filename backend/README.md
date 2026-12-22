# Atlas Studio API

NestJS + Prisma + PostgreSQL (Neon), with Swagger (OpenAPI) to document and try the API in development.

- Phase 1: structure and health check.
- Phase 2: database schema.
- Phase 3: authentication and accounts.
- Phase 4: trips, scenarios, plans and expenses.
- Phase 5: the frontend uses this API for every account except the local demo.
- Security hardening: rate limit on sign-in and registration, Helmet headers, Swagger only in development ([docs/security.md](../docs/security.md)).
- PostgreSQL on Neon instead of SQL Server: the same model, cascades and rules.

## Requirements

- Node.js 24 (npm 12).
- A Neon project with two branches: `dev` for the API and `test` for the e2e tests. Each has a pooled connection string (host with `-pooler`) and a direct one.

Creating them and copying the strings is described step by step in [docs/getting-started.md](../docs/getting-started.md).

## Getting started

Dependencies are installed once, from the **repository root** (npm workspaces: `frontend`, `backend`, `packages/domain`):

```bash
npm install                 # in the repository root
cd backend
cp .env.example .env        # then paste the Neon strings and set a JWT_SECRET
npm run prisma:deploy       # creates the tables in the dev branch (applies prisma/migrations)
npm run start:dev           # http://localhost:3000/api, reloads on changes
```

| Script | What it does |
| --- | --- |
| `npm run start:dev` | Builds the shared domain, generates the Prisma client and starts the API in watch mode |
| `npm run build` | Same build steps once, output in `dist/` |
| `npm start` | Runs the built API (`node dist/main.js`) |
| `npm run test:e2e` | End-to-end tests against the separate test database (see below) |
| `npm run prisma:generate` | Regenerates the Prisma client after editing `prisma/schema.prisma` |
| `npm run prisma:migrate` | Development: creates a migration from the schema changes and applies it (`prisma migrate dev` on `DIRECT_URL`; Prisma creates and drops a temporary shadow database, which Neon's default role is allowed to do) |
| `npm run prisma:deploy` | Applies pending migrations without creating new ones (`prisma migrate deploy`) |

Prisma's CLI (migrations, `prisma studio`) always uses the direct connection (`DIRECT_URL`, see `prisma.config.ts`). It refuses a host with `-pooler`, because migrations need a session of their own, which the pooler does not guarantee. `prisma generate`, and so the build, needs no database.

## Configuration (`.env`)

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | (required) | Neon `dev` branch, **pooled** (`postgresql://…@ep-…-pooler.…neon.tech/…?sslmode=verify-full`). The API uses it |
| `DIRECT_URL` | (for migrations) | Neon `dev` branch, **direct** (same host without `-pooler`). The Prisma CLI uses it |
| `JWT_SECRET` | (required) | Random string of at least 32 characters that signs the access tokens. Generate one with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `JWT_EXPIRES_IN` | `7d` | Token lifetime: seconds, or a number with a unit (`15m`, `12h`, `7d`) |
| `PORT` | `3000` | HTTP port |
| `CORS_ORIGIN` | `http://localhost:4200` | Origins allowed to call the API (comma-separated) |
| `NODE_ENV` | (none) | `production` turns Swagger off |
| `AUTH_RATE_LIMIT` | `5` | Sign-in and registration attempts allowed per client IP within the window (each route counted apart) |
| `AUTH_RATE_WINDOW` | `60` | Length of that window, in seconds |
| `WEB_APP_DIR` | the frontend build in production, none otherwise | Folder of the built app to serve on the same origin (see "Serving the app") |
| `TRUST_PROXY` | (off) | Behind a reverse proxy, which proxies may set `X-Forwarded-For` (`1`, `loopback`, an address…), so the rate limit sees the client's IP. See [docs/security.md](../docs/security.md) |
| `TEST_DATABASE_URL` | (for e2e) | Neon `test` branch, pooled |
| `TEST_DIRECT_URL` | (for e2e) | Neon `test` branch, direct |

- `.env` is ignored by git; `.env.example` is the template.
- Variables already set in the environment take precedence over the file.
- The API refuses to start without a PostgreSQL `DATABASE_URL`, or with a missing or placeholder `JWT_SECRET`.
- Write `sslmode=verify-full` where Neon shows `sslmode=require`. node-postgres treats `require` as `verify-full` and prints a security warning for it.
- The Prisma client talks to PostgreSQL through `@prisma/adapter-pg` (node-postgres), which keeps a small pool of TCP connections to Neon's pooler. That suits a long-running Node server. `@prisma/adapter-neon`, which uses Neon's serverless driver over WebSockets and HTTP, is meant for serverless and edge functions.

## Authentication

- **Getting a token.** `POST /api/auth/register` and `POST /api/auth/login` return a JWT (`accessToken`, HS256, signed with `JWT_SECRET`, lasting `JWT_EXPIRES_IN`). Send it as `Authorization: Bearer <token>`.
- **The global guard.** Every route requires the token except register, login and health; routes opt out with `@Public()`. A token is rejected when:
  - its account was deleted or deactivated;
  - it was issued before the last password change (`User.passwordChangedAt`, compared with the token's `iat`). `iat` has whole seconds, so a token issued in the same second as the change is still accepted.
- **Changing the password** returns a new token, so the session that changed it carries on while the others end.
- **Passwords.** Hashed on the server with PBKDF2-HMAC-SHA256 from `node:crypto`:
  - 600,000 iterations, a random 16-byte salt and a 32-byte key;
  - stored in the `password*` columns and compared in constant time;
  - in the same format as the frontend's local accounts (shared constants in `@atlas/domain`).
- **Sign-in errors.** A wrong password and an unknown email get the same `401 invalidCredentials`, and both take the time of a full hash.
- **Deactivated accounts.** Signing in again reactivates a deactivated account (`reactivated: true`).
- **Rate limit.** Sign-in and registration allow 5 attempts per minute per client IP (`AUTH_RATE_LIMIT`, `AUTH_RATE_WINDOW`), each route counted apart. Past it they answer `429 tooManyAttempts` with `Retry-After`.
- **In Swagger** (development only; not served with `NODE_ENV=production`). Sign in with `POST /api/auth/login`, copy `accessToken`, press **Authorize** and paste it. The token is kept across page reloads.
- **Security headers.** Helmet on every response, with a CSP that loads nothing on API responses and Helmet's default one for Swagger UI.

Security measures, the known limitation of the token in `localStorage` and how to move to httpOnly cookies: [docs/security.md](../docs/security.md).

## Serving the app

With `NODE_ENV=production` (or `WEB_APP_DIR` set) the API also serves the built frontend, `frontend/dist/atlas-studio/browser`, on the same origin. This is how it runs on Render ([docs/deployment.md](../docs/deployment.md)).

- `/api/…` is the API, unchanged; its unknown paths keep their JSON 404.
- Files of the app are served as they are:
  - names with a content hash (`main-TEBVPHDH.js`, `chunk-…`, `media/…`) are cached for a year;
  - the rest (translations, fonts, `favicon.ico`) are revalidated.
- Any other GET without a file extension returns the app's index (`index.csr.html`: SSR is configured, but every route renders on the client), so reloading `/trips/…/studio` works. A missing file such as `/old-chunk.js` stays a 404.
- The pages get their own Content-Security-Policy (see [docs/security.md](../docs/security.md)).
- Without a build in that folder, the API logs a warning and runs alone.

## Currencies

- **Any ISO 4217 currency.** Trips, plans, stays, car rentals, options, bookings and payments take any ISO 4217 code. The app ships with eight: EUR, USD, GBP, JPY, CHF, DKK, MXN and MDL. Users can add any other, with its rate.
- **Rates.** `preferences.rates` maps codes to units per 1 EUR, e.g. `{ "EUR": 1, "RON": 4.97 }`. They are stored in `ExchangeRate`, one row per user and currency.
  - `null`, or no rows, means "use the defaults".
  - A built-in currency left out uses its default.
- **Removing an added currency.** Leaving it out of `rates` removes it. That is refused with `409 currencyInUse` while anything of yours is priced in it.
- **Limits.** At most 100 currencies; rates greater than 0.
- **General expenses.** A plan without a date is a general expense (travel insurance, an eSIM, a city tax): it counts only in the budget. Its optional `category` (`stay`, `transport`, `activity`, `food` or `other`; a CHECK constraint in migration `*_item_category`) is the budget category when it is not the type's own, e.g. a city tax of type `other` counted as `stay`. Plans without it count in their type, as before.
- **Journeys with stops.** A plan's optional `segments` are its legs, in order: 2 to 8 (`SegmentDto`: `from`/`to` places, `departDate`/`departTime` and `arriveDate`/`arriveTime` (`YYYY-MM-DD`, `HH:mm`), optional `departZone`/`arriveZone` (IANA zones), `carrier`, `number`, and `leaveAirport` on the leg that lands at a stop the traveller leaves). Stored as one JSONB column (migration `*_flight_segments`); left out for a direct journey. The plan's own times and places are still sent and kept: the app derives them from the first and last legs.
- **A journey placed in a leg by hand.** `pinnedLeg: true` (migration `*_pinned_leg`, false by default and left out when false) means the journey belongs to the leg that reaches its `destinationId`, set by the user; Route & logistics keeps it there whatever its date.
- **Transport modes** are `TRANSPORT_MODES` of @atlas/domain: flight, train, bus, car, ferry and other. The old "transfer" was retired: migration `*_transfer_to_car` turned saved ones into cars, and the API refuses it (`400 validation`). Local (demo) data reads it as a car (`withCurrentMode`).
- **Stay prices.** A stay's `nightlyRate` is per night and room (`priceMode: "night"`, the default, times `rooms`: 1 by default, up to 999), or the total for the whole stay (`"total"`, saved with `rooms` 1 whatever is sent). Older clients that send neither get a price per night for one room. CHECK constraints keep both values valid. Migration `*_stay_total_whole_stay` turned totals saved per room into price × rooms with one room, so their totals did not change.
- **Car rentals.** A scenario's `rentals` (`RentalDto`, migration `*_rentals`) travel in `PUT …/scenarios/:id` and come back in `GET …/scenarios`, like stays: `name` (the car), optional `provider` and `destinationId` (the stop it is picked up at), `pickup`/`dropoff` places (no drop-off place means the same as the pick-up), `pickupDate`/`pickupTime`/`pickupZone` and `dropoffDate`/`dropoffTime`/`dropoffZone` (the drop-off never before the pick-up, else `400 validation`), and `price` per day (`priceMode: "day"`, the default) or for the whole rental (`"total"`), with `priceOriginal`. The app charges 24-hour blocks from the pick-up, rounded up (`rentalDays` in @atlas/domain). Bookings take `targetType: "rental"` and comparisons `kind: "rental"`; a removed stop only unlinks its rentals.
- **Prices entered in another currency.** A plan's `cost`, a stay's `nightlyRate` and a rental's `price` are in the trip's currency (the app converts them when saving). `costOriginal` / `nightlyRateOriginal` / `priceOriginal` keep the price as entered and the rate used (`{ "amount": 25, "currency": "EUR", "rate": 1.08 }`, trip-currency units per unit), or are left out. In the database they are three nullable columns each, all set or all null (CHECK), with a positive rate. Their currency also counts as in use.

## Errors

Every error has the same shape: `{ statusCode, code, message, errors? }`. `code` is stable; the account codes match the frontend's `auth.errors.<code>` keys. `validation` errors list every problem in `errors`. In Swagger, each error response shows one example per code it can carry.

| Status | `code` |
| --- | --- |
| 400 | `nameRequired`, `invalidEmail`, `weakPassword`, `validation`, `referenceNotFound` (a plan, stay, rental, destination, scenario, option or booking the body points at is not in the trip) |
| 401 | `invalidCredentials` (sign-in), `notSignedIn` (missing, invalid or expired token; account deleted or deactivated; password changed since) |
| 403 | `wrongPassword` (the current password asked again is wrong) |
| 404 | `tripNotFound` (also for another user's trip), `scenarioNotFound` |
| 409 | `emailTaken`, `idConflict` (the id is used by another record), `bookingExists` (needs `removeBookings=true`), `optionLocked`, `lastScenario`, `currencyInUse` (a currency you added is still used by a trip, plan, stay, rental, option, booking or payment) |
| 429 | `tooManyAttempts` (sign-in or registration past the rate limit; see `Retry-After`) |

## Endpoints

The trip resources mirror the frontend repositories in `frontend/src/app/data/repositories.ts`:

- a trip comes without its scenarios and expenses, which are separate resources;
- a scenario comes without its plans.

Every route except register, login and health needs a token.

| Method | Path | Description |
| --- | --- | --- |
| POST | `/api/auth/register` | Creates an account and returns an access token |
| POST | `/api/auth/login` | Signs in (and reactivates a deactivated account) |
| GET | `/api/auth/me` | The signed-in user |
| GET | `/api/users/me` | Your profile |
| PATCH | `/api/users/me` | Edits your name, email or photo (only the fields sent) |
| DELETE | `/api/users/me` | Deletes your account and all your trips (asks for the password) |
| PUT | `/api/users/me/password` | Changes your password (asks for the current one); tokens issued before stop working |
| POST | `/api/users/me/deactivate` | Deactivates your account until you sign in again (asks for the password) |
| GET | `/api/users/me/preferences` | Your preferences (defaults until you save them) |
| PUT | `/api/users/me/preferences` | Saves your preferences, with your exchange rates (see "Currencies") |
| GET | `/api/trips` | Your trips (with bookings and tasks; scenarios and expenses are separate resources) |
| DELETE | `/api/trips` | Deletes all your trips (removeBookings=true if any has bookings) |
| GET | `/api/trips/:tripId` | One of your trips |
| PUT | `/api/trips/:tripId` | Creates or replaces a trip; its scenarios and expenses are kept |
| DELETE | `/api/trips/:tripId` | Deletes a trip with everything in it (removeBookings=true if it has bookings) |
| GET | `/api/trips/:tripId/scenarios` | Scenarios of a trip in display order (without plans) |
| PUT | `/api/trips/:tripId/scenarios/:scenarioId` | Creates (appended) or replaces a scenario; its plans are kept |
| DELETE | `/api/trips/:tripId/scenarios/:scenarioId` | Deletes a scenario with its route, stays, rentals, plans and comparisons (removeBookings=true if it has bookings) |
| POST | `/api/trips/:tripId/scenarios/:scenarioId/duplicate` | Copies a scenario with new ids: route, stays, rentals, plans and comparisons, never bookings or payments |
| GET | `/api/trips/:tripId/scenarios/:scenarioId/plans` | Plans of a scenario, in order |
| PUT | `/api/trips/:tripId/scenarios/:scenarioId/plans/order` | Sets the order of the plans (every plan id, once) |
| PUT | `/api/trips/:tripId/scenarios/:scenarioId/plans/:planId` | Creates (appended) or replaces a plan |
| DELETE | `/api/trips/:tripId/scenarios/:scenarioId/plans/:planId` | Deletes a plan and its comparison (removeBookings=true if it is booked) |
| GET | `/api/trips/:tripId/expenses` | Expenses (payments of the bookings) of a trip |
| PUT | `/api/trips/:tripId/expenses/:expenseId` | Creates or replaces an expense of one of the trip bookings |
| DELETE | `/api/trips/:tripId/expenses/:expenseId` | Deletes an expense |
| GET | `/api/health` | Checks that the API is running and can reach the database |

- **Validation and formats.**
  - Bodies are validated against their DTO classes (class-validator), with the enumerations of `@atlas/domain` (statuses, plan and comparison kinds). Unknown fields are rejected.
  - Currencies are any ISO 4217 code (`isCurrencyCode` in `@atlas/domain`, checked against `Intl.supportedValuesOf('currency')`): `RON` is accepted; `ABC`, `ron` and `EURO` are not.
  - JSON bodies can be up to 5 MB, because photos travel as data URLs.
  - Dates are `YYYY-MM-DD`, times `HH:mm` and timestamps ISO 8601.
- **Ownership.**
  - Each user reads and changes only their own trips. Another user's trip, or a trip that does not exist, answers `404 tripNotFound` for the trip and everything under it, and nothing changes.
  - Ids are unique across the database: an id already used by someone else's record answers `409 idConflict`.
- **Idempotent deletes.** Deleting a scenario, plan or expense that is already gone answers `204`.
- **Transactions.** Every write runs in one transaction.
  - References are `NO ACTION` foreign keys, so what depends on something is deleted first: payments, then bookings, then options, comparisons, stays, rentals, plans and destinations, then the scenario or trip.
  - Plans and rentals of a removed destination lose their destination, as the app does (`removeDestination` in `@atlas/domain`).

### Booking rules

These are the rules of the app (`AtlasStore` and `@atlas/domain`), applied on the server:

- **Bookings are only deleted with explicit confirmation.** Deleting a booked plan, removing a booked stay, rental or option from a scenario, or deleting a scenario or trip with bookings answers `409 bookingExists`. Repeating it with `?removeBookings=true` deletes those booking records with their payments, the equivalent of the app's "… and booking record".
- **A booking left out of `PUT /api/trips/:tripId`** is deleted with its payments. Removing the booking record is itself the explicit action, as in the app.
- **A booked option cannot change.** Changing the chosen option of a comparison whose plan, stay or rental is booked answers `409 optionLocked`.
- **Duplicating a scenario never copies bookings or payments.** `POST …/duplicate` uses `duplicateScenario` from `@atlas/domain`: new ids, with comparisons pointing at the copied plans, stays and rentals.
- **Bookings point inside their trip.** Each booking points at a scenario of the trip, a plan, stay or rental of that scenario and, if any, an option compared for it. There is at most one booking per plan, stay or rental, and payments belong to a booking of the same trip.
- **A trip keeps at least one scenario** (`409 lastScenario`). Deleting the active or main scenario moves the trip to the first remaining one.

### Write order for clients

A record can only point at what is already saved: bookings at their scenario, plan, stay or rental and option; comparisons at their plan; expenses at their booking. The frontend's `TripSync` (`frontend/src/app/state/trip-sync.ts`) orders its writes for that:

- The trip goes first without the bookings of new plans, stays, rentals or options, and again at the end with them. Stays and rentals travel inside the scenario, so their comparisons go with them.
- A scenario goes before its plans without the comparisons of new plans, and again after them.
- Duplicating a scenario uses `POST …/duplicate`.
- A booking that moves to a new target (a plan converted into a stay, or a car journey into a rental) keeps its old target, without its option, in the first trip save, so it is never deleted with its payments. It moves in the last trip save, and only then is the old plan deleted, with no `removeBookings` needed.

`activeScenarioId` and `primaryScenarioId` have no foreign key, so a new trip can be saved before its first scenario.

## Database

Fourteen tables mapped from `@atlas/domain`: User, Preferences, ExchangeRate, Trip, Scenario, Destination, Stay, Rental, ItineraryItem, AlternativeGroup, Alternative, Reservation, Payment and Task. Diagram and design decisions: [docs/diagrams/er.md](../docs/diagrams/er.md).

- Composition deletes in cascade. Other references are `NO ACTION` foreign keys, so a booking is never deleted as a side effect: the API removes referencing rows first, in one transaction.
- Reservation and Payment belong to the trip.
- Value objects (Money, GeoPoint, Budget…) are columns.
- Expense is derived and not stored.
- The first migration, `prisma/migrations/*_init/migration.sql`, ends with two CHECK constraints added by hand: a comparison or a booking targets exactly one plan or stay. Migration `*_rentals` recreated them for three targets (plan, stay or rental), tied a comparison's `kind` to its target column, and added the CHECKs of `Rental`.
- `User.passwordChangedAt` makes tokens issued before a password change invalid.
- `Trip.activeScenarioId` and `primaryScenarioId` are required columns without a foreign key.
- Timestamps are `timestamp(3)` holding UTC, dates are `date`, money is `numeric(14, 2)`, texts are `varchar(n)` and photos are `text`. Emails are stored in lower case, so the unique index works even though PostgreSQL compares case-sensitively.

## End-to-end tests

`npm run test:e2e` runs `scripts/e2e.mjs`:

1. **Picks the test database:** `TEST_DATABASE_URL` (pooled, for the app) and `TEST_DIRECT_URL` (direct, for the migrations), both on Neon's `test` branch. It refuses to run, so the development data is never touched, when:
   - either is missing;
   - they point at two different databases;
   - `TEST_DIRECT_URL` goes through the pooler;
   - the database is the one in `DATABASE_URL` or `DIRECT_URL`.

   It compares the host, without `-pooler`, plus the port and the database name. `test/helpers.ts` checks again, before emptying anything, that the app is talking to the database the runner chose.
2. **Prepares it:** applies the migrations and builds the tests (`tsconfig.e2e.json` → `dist-e2e/`).
3. **Runs them** with Node's test runner (`node:test` + `fetch`), against the real app on a free port. Each file starts by emptying the test database. The tests use their own JWT secret.

| File | Covers |
| --- | --- |
| `test/auth.e2e-spec.ts` | Registration, sign-in, reactivation, missing and invalid tokens |
| `test/users.e2e-spec.ts` | Profile, password change (and the sessions it ends), preferences, deactivate and delete, isolation of accounts |
| `test/web-app.e2e-spec.ts` | The built app on the same origin: app routes return index.html, file caching, missing files and /api stay 404 (JSON), no Swagger in production, the pages' CSP |
| `test/currencies.e2e-spec.ts` | Any ISO 4217 currency with its rate, invalid codes and rates, trips and plans in added currencies, prices entered in another currency with their rate (kept, validated, counted as in use), removal refused while in use (only among your own trips) |
| `test/trips.e2e-spec.ts` | Trips, scenarios, plans and expenses: create, read, replace, reorder, delete, validation and references |
| `test/bookings.e2e-spec.ts` | The booking rules: confirmation to delete, locked option, duplicate without bookings, bookings inside the trip |
| `test/rentals.e2e-spec.ts` | Car rentals: save and read, validation, unlinked by a removed stop, bookings (with and without `removeBookings`), comparisons and locked option, duplicate, currency in use, and the database CHECKs |
| `test/isolation.e2e-spec.ts` | Another user gets 404 on every trip route and cannot reuse ids or point bookings at someone else's records |
| `test/security.e2e-spec.ts` | Rate limit (429 after 5 attempts, per route and per address, other routes unlimited), Helmet headers, CORS, Swagger in development and not in production |

The runner raises `AUTH_RATE_LIMIT` for every file, since they all sign up from 127.0.0.1. `security.e2e-spec.ts` sets the real limit for itself, through `startApp(env)`.

`test/fixtures.ts` builds records shaped like the app's.

## Structure

```
backend/
  prisma/schema.prisma     data model (PostgreSQL)
  prisma/migrations/       SQL migrations, applied in order
  prisma.config.ts         Prisma CLI configuration (reads DIRECT_URL, refuses the pooler)
  scripts/e2e.mjs          e2e runner (checks the test database, migrations, node --test)
  scripts/database-target.mjs  which database a connection string points at (host without -pooler, port, name)
  src/
    main.ts                bootstrap
    app.setup.ts           /api prefix, trust proxy, Helmet, CORS, body size, validation, Swagger outside production, the built app (shared with the tests)
    web-app.ts             serves the built frontend: files, index.html for app routes, the pages' Content-Security-Policy
    app.module.ts
    config.ts              environment settings, checked at startup
    env.ts                 loads .env with Node's built-in loader
    common/                error shape and codes (ApiErrorDto, ApiErrorResponse for Swagger) and the validation pipe
    auth/                  register, login, me; JWT guard (global), @Public(), @CurrentUser(), PBKDF2 hashing
    users/                 /users/me: profile, password, deactivate, delete, preferences
    trips/                 trips, scenarios, plans and expenses: DTOs, row ↔ record mappers, ownership and booking rules
    prisma/                PrismaService (Prisma client with the node-postgres driver adapter), global module
    health/                GET /api/health
    generated/prisma/      generated Prisma client (ignored by git)
  test/                    e2e tests and fixtures
```

## Shared domain

The entities and business rules live in `packages/domain` (`@atlas/domain`), used by both the frontend and this API.

- **What the API takes from it:**
  - the enumerations it validates with;
  - the account rules;
  - the PBKDF2 parameters;
  - `duplicateScenario`.
- **How:** it imports the built package (`packages/domain/dist`, built by `npm run build` and `start:dev`).
- **Texts on the server:** they come out as their translation keys and formatting uses en-US, until the API plugs in its own translations with `configureDomainI18n`.
