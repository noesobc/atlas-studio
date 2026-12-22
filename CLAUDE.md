# Atlas Studio

## Language

- Everything committed to Git is in English: files, documentation, diagrams, code comments and commit messages.
- Exceptions: the app's translation files (`frontend/src/assets/i18n/es.json`, `ro.json`), tests that check those translations, and data that must match text already stored by users (e.g. the legacy sample names in `frontend/src/app/data/seed.ts`).
- Talk to the user in Spanish.

## Repository

- npm workspace: run `npm install` once in the root; each app's scripts run inside its own folder.
- Setup from scratch (Neon project and branches, `backend/.env`, migrations, both apps, tests): `docs/getting-started.md`. Keep it in step with the READMEs when setup changes.
- Secrets live only in `backend/.env` (ignored by git); `backend/.env.example` lists every variable the code reads, with placeholders.
- Security (`docs/security.md`):
  - sign-in and registration are rate-limited per IP with `AuthThrottlerGuard` (`429 tooManyAttempts`, translated as `auth.errors.tooManyAttempts`); the e2e runner raises the limit, and `test/security.e2e-spec.ts` sets the real one via `startApp(env)`;
  - Helmet on every response;
  - Swagger is off with `NODE_ENV=production`;
  - known limitation: the token lives in `localStorage`; the doc has the plan for httpOnly cookies.
- `frontend/`: Angular app (`npm start`, `npm test`). Needs the API running for every account except the local demo.
  - One scrollbar per screen.
  - ⋯ menus (`appMenu`) float in a CDK overlay anchored to their trigger, opening upwards when there is no room below. Any press outside (capture phase), a scroll or a hidden tab closes them, and that press does not also click what is underneath unless it is another ⋯; Escape closes and returns the focus to the trigger.
  - Dialogs use `app-modal`: a fixed header (with a `modal-tabs` slot), a body that scrolls, and the actions in `modal-actions`. Those are outside the `<form>`, linked with `[attr.form]="formId"`.
  - See frontend/README.md, "Scrolling and dialogs".
  - Phones (below 768px: `max-width: 767.98px`, `Viewport` in `core/viewport.ts`; frontend/README.md "Phones"):
    - 16px side margin (`--page-gutter`) and 12px between cards (`--card-gap`);
    - touch targets of 44×44px and fields with 16px text;
    - dialogs as bottom sheets;
    - tables shown as cards;
    - the main action (`collapse-mobile`) as a floating button above the bottom bar, secondary actions on the title line;
    - `text-size-adjust: 100%`, and no font size based on the window size.
    - desktop is for planning, phones for using the trip during it;
    - bottom bar: Home · Map · Calendar · Budget · avatar (opens Settings, where signing out is); My trips, Trip Studio and Scenarios are reached from Home (featured trip, ⋯ menu of each card, "See all");
    - Home: a "Today" card on top while the current trip is under way (today's plans and the next one, opening the calendar on today);
    - Map page (`/map`): day strip and the day's map with the same framing as Trip Studio (`StudioState`), a card with Edit on marker tap;
    - Trip Studio: planning only (Route & logistics with compact destination cards, then Daily agenda: the same tab order as desktop; the agenda opens first), no map or budget tabs, day strip, compact scenario picker, no dragging or resizing;
    - calendar: Agenda (default) and Month only, no map, no dragging; sideways swipes change the day or month (`SwipeDirective`, passive listeners, not on the day strip).
  - Date and time fields are the app's own (`app-date-field`, `app-time-field`), never native inputs: dates dd/mm/yyyy (es, ro) or mm/dd/yyyy (en), times 24-hour, a keyboard-friendly calendar and quarter-hour list in a CDK overlay.
  - Time zones show as GMT±N in every language (`zoneShortName`).
  - A stop on the way reads as its city or station, never a street (`stopName` in @atlas/domain; the frontend plugs in its offline cities in `core/stop-names.ts`).
  - Conflicts (`findConflicts`): no minimum length or margin, touching plans are fine, zoned plans compare real instants (frontend/README.md "Calendar: dragging and conflicts").
  - A city can be visited twice: each visit is its own destination ("Add another visit" in the stop's ⋯ adds it right after the original, `AtlasStore.addVisit`); journeys and plans go to the visit that covers their date, lists name visits by their dates (`shared/destination-visits.ts`). Connected journeys (one leaves within 30 km of where the other arrived, the same day, not before it) travel together to the leg where the last one arrives, but only through a place that is not a stop: arriving within 30 km of a stop of the route ends the chain.
  - Route & logistics (desktop): stays are dragged onto another stop (`moveStayTo`, warning when outside that visit's dates) and journeys onto another leg (`pinJourneyToLeg`: `ItineraryItem.pinnedLeg`, migration `*_pinned_leg`, also set by "Arrives in … · Change"); a pinned journey stays in its leg whatever its date or connections. Grip on hover, highlighted drop zones, Escape cancels; phones and keyboard use the forms.
  - Splitters (`ResizeHandleDirective`) sit beside the panel's scrollbar, never over it.
  - Trip Studio has no budget panel (the budget page is in the sidebar) and its planning panel is always shown; the trip is edited from My trips.
  - Desktop headings carry no button for what the sidebar or a card already gives ("Plan a new trip", "New scenario"); Budget has "Add expense" in the expenses heading and the trip's currency as a card under the payments card (phones too). Phones keep the floating buttons.
  - Trip Studio's tabs: Route & logistics (legs "Getting there" / "A → B" / "Way home" with their journeys, stops with stays, car rentals and local journeys; `routeLogistics`), then Daily agenda (activities, food, other; journeys, stays and rentals only as context rows that open the route). Stays, rentals and journeys are added and edited in the route, plans in the agenda; general expenses in neither.
  - Stays: check-in/check-out are markers (never conflicts, never busy when adjusting times); the price is per night and room (× nights × rooms) or the total for the whole stay, never multiplied, with the rooms hidden and saved as 1 (`priceMode`, `rooms`, `stayTotal`; migrations `*_stay_price_mode` and `*_stay_total_whole_stay`, `withStayTotal` for local data). "Adjust times" never squeezes plans to 23:59: what does not fit stays put and the toast says so. Two stays sharing a night are a warning in Route & logistics and Budget (`overlappingStays`), never a conflict.
  - Car rentals: `Rental` in `Scenario.rentals` (table `Rental`, migration `*_rentals`; `rentals.ts` in @atlas/domain, frontend/README.md "Car rentals"):
    - added and edited inside their stop in Route & logistics (`RentalFormDialog`: centered, bottom sheet on phones; pick-up and drop-off blocks, drop-off at the same place by default, "Already booked?"); ⋯ menus with `appMenu`; dated like the other rows ("FRI 14 · 10:00 → SAT 15 · 10:00"); later stops it still covers show a discreet "Car rented in {stop}" line that selects it (`RouteStop.carried`);
    - price per day or for the whole rental (`priceMode`), days in 24-hour blocks from the pick-up, rounded up (`rentalDays`); a Transport line in Budget; options compared per day;
    - pick-up and drop-off are markers (agenda context rows, calendar, Today, map), never conflicts;
    - bookings (`targetType: 'rental'`) and comparisons (`kind: 'rental'`): `Reservation.rentalId` and `AlternativeGroup.rentalId`, with the "exactly one target" CHECKs recreated for three targets;
    - "Convert into a car rental" on car journeys (`convertItemToRental`, booking moved like "Convert into a stay"); the `car` mode is labelled "Transfer" (taxi, Uber) so it is not mistaken for a rental.
  - Bookings are edited inside the form of each plan, stay and rental ("Already booked?" unfolds `app-booking-section`, `features/planner/booking-section.ts`); no separate booking dialog. "Booking & payments" opens the form with the section open; switching it off asks before deleting the record on save.
  - Journeys with stops: legs in `ItineraryItem.segments` (2–8, JSONB column, migration `*_flight_segments`; `segments.ts` in @atlas/domain, frontend/README.md "Journeys with stops"). The journey's own ends come from the first and last legs (`withSegments`). The form edits legs, not stops (`journey-legs.ts`): one leg is a plain journey, "Add leg" only for flight, train, bus and ferry; day, times, origin, arrival place and destination come from the legs, the destination being the nearest one within 50 km of the last place, else the arrival day's (a discreet "Change" overrides it). Carrier, number and "I leave the airport/station/port" labels follow the mode. Modes: flight, train, bus, car, ferry, other ("transfer" retired: migration `*_transfer_to_car`, `withCurrentMode` for local data). "I leave the airport" (`leaveAirport` on the leg that lands at the stop) makes the stop free time: no conflict, not busy when adjusting times (`busyIntervals`); a free stop is a context row with "+" in the daily agenda and a band in the calendar (one block per leg, dragged as a whole). Choosing a comparison option keeps the times of a journey with stops.
  - General expenses: plans without a date (insurance, eSIM, city tax), as "No date" rows at the end of the Budget expenses table (with a "General expenses" filter) and the PDF's last row; added from Budget and edited in the short form (`ItemFormDialog` with `general`: concept, category, price, quantity, notes, booking; no type, day, times or place), always named by their concept (with the category unless it is "Other"); optional `ItineraryItem.category` overrides the type's budget category (migration `*_item_category`).
  - Maps and place search: Stadia Maps (`map/map-provider.ts`; frontend/README.md "Maps", docs/deployment.md "Maps and place search"):
    - Alidade Smooth raster tiles with the Stadia, OpenMapTiles and OpenStreetMap attribution; autocomplete with the existing pause, 3-character minimum, cache and one request at a time; the offline cities stay as the fallback;
    - the website is authorized by domain (no key); a quota (429) or domain (401/403) refusal shows a notice instead of tiles;
    - the native app's key comes from `STADIA_API_KEY` at build time (`frontend/scripts/ng.mjs`, `--define`), never written in the repo;
    - CSP: `img-src` tiles.stadiamaps.com, `connect-src` api.stadiamaps.com and tiles.stadiamaps.com.
  - Scenario PDF export, a summary (`features/scenarios/export/`, frontend/README.md "PDF export"):
    - day by day shows everything dated: journeys, check-ins/outs, car pick-ups/drop-offs and every plan, booked or not, booked lines in bold green ending with " *" (note "* Booked"); empty days left out, one line per element, no cost per day; stays with their total when prices are included; the route lists each visit;
    - made in the browser with pdfmake, loaded on demand, using the fonts in `public/fonts/`;
    - never includes notes, discarded options or booking details;
    - each line is measured with the font metrics in `font-metrics.ts` and wraps onto more lines when longer than the column (never cut) (regenerate with `node scripts/font-metrics.mjs` if the fonts change);
    - files are handed over through `FileExport`, which a Capacitor app replaces.
- `backend/`: NestJS API (`npm run start:dev`).
  - Phase 1 done: structure, Prisma, Swagger at /api/docs and GET /api/health.
  - Phase 2 done: schema and initial migration (`backend/prisma/`, diagram in `docs/diagrams/er.md`). Cascades only along composition; every other reference is a NO ACTION foreign key.
  - Phase 3 done: JWT auth (register, login, me; global guard, @Public() opts out) and /users/me (profile, password, deactivate, delete, preferences). Errors carry a stable `code` matching the frontend's `auth.errors.*`.
  - Database: PostgreSQL on Neon, through `@prisma/adapter-pg` (node-postgres).
  - Currencies are any ISO 4217 code (`isCurrencyCode` in @atlas/domain).
    - Eight are built in; users add more, with rates per EUR in the `ExchangeRate` table (`preferences.rates`).
    - An added currency cannot be removed while anything of the user uses it (`409 currencyInUse`; the frontend checks first).
    - Plans and stays are saved in the trip's currency: a price in another currency is converted with the current rate, and the price as entered plus the rate are kept (`costOriginal`, `nightlyRateOriginal`; migration `*_original_prices`). Everything shows and adds up only the converted price; a new trip currency reprices from the originals (`repriceScenario`).
    - Branch `dev`: `DATABASE_URL` (pooled, host with `-pooler`) for the API, and `DIRECT_URL` (direct) for the Prisma CLI. `prisma.config.ts` refuses a pooled `DIRECT_URL`.
    - Branch `test`: `TEST_DATABASE_URL` and `TEST_DIRECT_URL`.
    - The user writes the real strings in `backend/.env`; never ask for them in the chat. Use `sslmode=verify-full`.
    - Don't use `neon init` or `neon deploy`.
  - e2e tests: `npm run test:e2e` in `backend/`, only against the `test` branch. `scripts/e2e.mjs` refuses missing `TEST_*` variables, two different databases, a pooled direct URL, or the `dev` database; `test/helpers.ts` checks again before emptying it.
  - Phase 4 done: /api/trips, /scenarios, /plans and /expenses, mirroring the frontend repositories; ownership (404 otherwise), the booking rules of @atlas/domain (removeBookings=true to delete bookings, locked booked option, duplicate via POST …/duplicate without bookings), dependents deleted first inside one transaction. Changing the password ends older sessions (User.passwordChangedAt vs token iat).
  - Records can only point at what is already saved; the frontend's `TripSync` orders its writes for that (backend/README.md, "Write order for clients").
  - Migrations: one PostgreSQL `*_init`, with the CHECK constraints of Reservation and AlternativeGroup added by hand. New migrations: `prisma migrate dev --create-only` (or `migrate diff`), review the SQL, then `migrate deploy`.
- `packages/domain/` (`@atlas/domain`): shared entities and rules.
  - The frontend compiles `src/` (path alias in `frontend/tsconfig.json`); the backend uses `dist/` (CommonJS).
  - Texts and locale come in through `configureDomainI18n`; the frontend plugs in Transloco in `core/i18n/locale.ts`.

## Backend (decided; phases 1 to 5 implemented)

- **Stack:** NestJS + Prisma + PostgreSQL (Neon), with Swagger (OpenAPI) to document and try the API. All TypeScript; reuse the rules and tests of `packages/domain/` on the server.
- **Storage per account:**
  - Demo account: IndexedDB and the seed, only in the development build.
  - Every other account: everything is read and saved in PostgreSQL through the API; nothing in IndexedDB.
  - The repository implementation is chosen at sign-in depending on the account.
- Production has no demo account and no local storage, so only the API is used (`/api` on the same origin).
- **Deployment (Render, `render.yaml`, docs/deployment.md):** one web service, Frankfurt, free plan; it deploys on every push to `main`.
  - The API serves the built frontend (`backend/src/web-app.ts`): app routes return `index.csr.html`, and the pages get their own CSP, with inline scripts allowed by hash.
  - Build: `npm ci --include=dev && npm run build:prod`. Start: `npm run start:prod`, which runs migrate deploy, then the API.
  - The secrets (`DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`) are filled in on Render, never in the repo.

### Phase 5 (done): the frontend on the API

- **Repository selector:** `RepositorySelector` (`frontend/src/app/data/repository-selector.ts`) returns the set of the signed-in account (`AuthService.storage`): `API_REPOSITORIES` (`data/http.repositories.ts`) or `LOCAL_REPOSITORIES` (IndexedDB). `TripSync` and the account dialog ask it on every call.
- **Pending writes tied to their account:** each write in the `TripSync` queue keeps the repository set it was made for.
- **`AccountAuthService`** dispatches: in development, `demo@atlas.studio` goes to `LocalAuthService` (`LOCAL_AUTH`); everything else to `HttpAuthService`. The saved session records its kind (`atlas.session.storage`). The token lives in `TokenStore`; `apiInterceptor` sends it and signs out on `401 notSignedIn`.
- **IndexedDB only in development:** `environment.development.ts` imports `data/local.ts` (IndexedDB repositories and local accounts) like the demo; `frontend/scripts/check-bundle-demo.mjs` checks production has none of it.
- **Account deletion:** the API deletes trips and preferences; the dialog only deletes them in the browser for the local account.
- **Write order:** `tripChanges` writes records after what they point at (bookings of new targets in a second trip save, comparisons of new plans in a second scenario save). A booking that moves to a new target ("Convert into a stay") keeps its old target in the first save, and the old plan is deleted last. Duplicating a scenario goes through the queue to `ScenariosRepository.duplicate` (`POST …/duplicate` on the API).
- **Booking confirmations** match the API: deleting a trip with bookings sends `removeBookings=true` only after the dialog; removing a comparison with a booked option needs `removeReservations`.

Unit tests register local storage (`provideIndexedDbRepositories()`) and `LocalAuthService`; `data/api.spec.ts` covers the HTTP side with `HttpTestingController`.
