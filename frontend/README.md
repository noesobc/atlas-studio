# Atlas Studio

A visual travel planner: organize trips, compare itineraries and manage budgets. Built for independent travelers and small agencies.

Angular 22 (standalone components, Signals, Reactive Forms), Angular CDK (drag & drop, dialogs), Leaflet with Stadia Maps (tiles and place search) and Transloco. Accounts and trips live on the Atlas Studio API ([backend/](../backend/README.md)); development builds also keep a demo account locally in IndexedDB.

## Getting started

```bash
npm install                # once, in the repository root (npm workspaces)
npm start                  # http://localhost:4200 (development build, with the local demo account)
npm test                   # unit tests (Vitest)
npm run build              # production build (API only: no demo, no local storage)
npm run check:prod-bundle  # production build + check that no demo data or local storage is in dist/
```

Every account except the demo needs the API running: `cd ../backend && npm run start:dev` (http://localhost:3000/api, see its README). Setting up the database (Neon) and the API on a new machine: [docs/getting-started.md](../docs/getting-started.md).

**Development** builds:

- create a demo account (`demo@atlas.studio` / `atlas-demo`, not shown in the app) that owns the sample trips: Amalfi Coast with three scenarios, Lisbon, Tokyo, Copenhagen and Moldova;
- keep the demo account and its trips locally in IndexedDB; every other account uses the API;
- give the demo account the trips saved before accounts existed;
- reset its password to `atlas-demo` on every start, so those credentials always work.

Only the demo account can restore the samples (Settings → Session).

**Production** builds contain no demo account, sample data, seed code or local storage: every account lives on the API (`/api` on the same origin).

**Browser checks.** `playwright` and `@axe-core/playwright` are development dependencies for looking at the real app in a browser (screenshots at desktop and phone widths, axe, keyboard focus). They use a Chromium of their own, separate from any installed browser; download it once with `npx playwright install chromium` (it goes to the user profile, not the repository). There are no browser tests in `npm test`: scripts that drive the app live outside the repository and sign in with the demo account (`npm start`) or with an API account (API on the `test` branch).

## Accounts

- **Screens.** Sign in (`/login`), create an account (`/register`) and settings (`/settings`: profile with name, photo and email, password, language, session and account status; `/profile` redirects there). The ⋯ menu next to the profile in the sidebar only has Settings and Sign out; on mobile, settings is in the bottom bar.
- **Deactivate or delete the account** (Settings → Account status, both ask for the password).
  - Deactivating signs you out and keeps your trips; signing in again reactivates the account.
  - Deleting removes the account and all its trips, bookings and payments: the API does it on the server, and for the local demo account the app deletes them from this browser.
- **Session required.** Every other page needs a session (`authGuard`). Signed-out visitors go to the sign-in screen, which links to registration, and return to the page they asked for. Unknown addresses show a 404 page.
- **Each trip belongs to one user** (`Trip.ownerId`).
  - The store loads only the signed-in user's trips, reloads on every sign-in or sign-out, and never saves or deletes another user's trips.
  - The API enforces the same.
  - Search only covers your own trips.
- **`AuthService`** (`core/auth/auth.service.ts`) is an abstract class used as the injection token: components and guards only know it. The app provides **`AccountAuthService`**, which sends:
  - the demo account (development builds only) to **`LocalAuthService`**, which hashes passwords with PBKDF2-HMAC-SHA256 (Web Crypto, 600,000 iterations, random 16-byte salt) and stores accounts in IndexedDB;
  - every other account to **`HttpAuthService`**, where the API checks the password and returns an access token.
- **The saved session** records which of the two it belongs to (`atlas.session.storage`), so a reload restores it with the right one.
- **Tokens.**
  - The token is kept in `localStorage` (`TokenStore`), and `apiInterceptor` (`core/api/api.ts`) adds it to API requests.
  - When the API answers `401 notSignedIn` (expired token, password changed elsewhere, account deactivated), the app signs out and goes to the sign-in screen.
  - Changing the password replaces the saved token with the new one the API returns.
- **Errors.** API error codes become `AuthError`s, so the screens show the texts they already have (`auth.errors.<code>`).
- **Photos.** Avatars are resized in the browser (400 px, WebP) like cover photos.

### Demo and local storage only in development

- **Environments.** `src/environments/environment.ts` (production) has no demo and no local storage. `angular.json` replaces it with `environment.development.ts` in development builds.
- **What only development imports.** That file is the only one that imports:
  - `data/demo.ts` and `data/seed.ts`;
  - `data/local.ts`, which provides the IndexedDB repositories and `LocalAuthService`.
- **Production bundle.** Since nothing else imports them, none of it is in the production bundle.
- **Checking it.** `scripts/check-bundle-demo.mjs` (`npm run check:prod-bundle`) checks the built output for strings that only exist there: the demo and seed, `indexedDB.open` and the browser's `deriveBits`. It also confirms they are present in a development build.

## Data layer

Data access goes through **asynchronous repository interfaces** in `data/repositories.ts`, abstract classes used as types. Their resources mirror the REST API ([backend/README.md](../backend/README.md), "Endpoints"):

| Repository | Resource | Methods |
| --- | --- | --- |
| `TripsRepository` | `/trips` (a trip without scenarios or expenses) | `list`, `save`, `delete` (with `removeBookings`), `deleteAllOf` |
| `ScenariosRepository` | `/trips/:tripId/scenarios` (without plans) | `list`, `save`, `delete`, `duplicate` |
| `PlansRepository` | `/trips/:tripId/scenarios/:scenarioId/plans` (itinerary items) | `list`, `save`, `delete`, `reorder` |
| `ExpensesRepository` | `/trips/:tripId/expenses` (payments) | `list`, `save`, `delete` |
| `PreferencesRepository` | `/users/me/preferences` | `load`, `save`, `delete` |
| `UsersRepository` | local accounts only (the API has its own) | `get`, `findByEmail`, `count`, `save`, `delete` |

- **Two implementations of the same classes:**
  - **HTTP** (`data/http.repositories.ts`, `API_REPOSITORIES`). Bodies only carry the fields the API accepts, with amounts rounded to cents. Deleting something already gone is fine.
  - **IndexedDB** (`data/indexed-db.repositories.ts`, `LOCAL_REPOSITORIES`, development only). One document per trip; every call is a read-modify-write of that document in a single transaction.
- **`RepositorySelector`** (`data/repository-selector.ts`) picks the set of the signed-in account (`AuthService.storage`). Callers ask it on every call, so signing in with another account switches storage.
- **`TripSync`** (`state/trip-sync.ts`) sits between the store and the repositories.
  - It assembles trips from their resources, and turns every store change into the minimal list of repository calls (`tripChanges`: only the plans, scenarios or expenses whose objects changed).
  - **Write order.** Records are written after what they point at, as the API requires.
    - The trip goes first without the bookings of new plans, stays, car rentals or options, and again at the end with them.
    - A scenario goes before its plans without the comparisons of new plans, and again after them.
  - **Queue.** Writes run one at a time, in order, and each keeps the storage of the account it was made for, so a write still waiting never lands in another account's storage. If one fails, it and the later ones wait, and nothing is lost or applied out of order.
  - **Errors.** The app shows "Some changes couldn't be saved yet" with **Retry**, or the API's reason when the app already has a text for it (a locked option, the last scenario, an ended session).
  - **Duplicating a scenario** goes through the queue to the repository: the API copies it in one request (`POST …/duplicate`), never with bookings or payments.
  - **A plan created already booked** ("Already booked?" in the plan form) is one store action, `saveItem(item, booking)`: the plan, its booking and the booking's payments change the trip at once, and `tripChanges` writes them as trip, plan, trip with the booking, then each payment. Saved plans save their booking right after the plan (`AtlasStore.saveBooking`).
  - **Bookings are edited inside each form** (plans, stays and car rentals; `BookingEditor` and `app-booking-section` in `features/planner/booking-section.ts`): "Already booked?" unfolds the provider, the code, the confirmed amount and the payments in the same form, with no separate dialog. "Booking and payments" in a ⋯ menu (`PlannerActions.booking`) opens the element's form with that section open and in view. Saving an edited booking keeps the ids of the booking and its payments, and when each was paid. Switching it off on a booked element shows a warning, and saving asks before deleting the booking record. A stay or rental being converted from a plan has no booking section: the plan's booking moves to it.
- **Loading** the user's data waits for pending writes, so reading never overtakes saving.
- **Bookings are only deleted with an explicit choice**, in the store as in the API.
  - Deleting a trip with bookings asks first, then sends `removeBookings=true`.
  - Deleting a booked plan, stay, car rental, destination or scenario, or removing a comparison whose option is booked, also removes the booking record (and its payments) only when the user chose so.

## Loading, error and empty states

- While the trips load, each screen shows a **skeleton** shaped like itself (Home, My trips, Trip Studio, Scenarios, Calendar, Budget; `shared/states/skeleton.component.ts`). Screen readers hear "Loading…" once, and animations stop with reduced motion.
- If loading fails, the screen shows an **error with Retry** (`shared/states/load-error.component.ts`), which loads the data again.
- **Empty states**: no trips yet (Home and My trips, with the "Plan a new trip" card under it), no trips matching the status (with "Clear filters"), nothing with a date in the calendar, an empty route or day in Trip Studio, no pending payments and no expenses in Budget. An unknown trip shows "We couldn't find this trip".
- Until the app has started (restoring the session) `index.html` shows a small splash instead of a blank page.

## Modules

| Route | Module |
| --- | --- |
| `/` | **Home**: next trip with a route map, countdown, tasks and financial summary; on phones, today's plans while a trip is under way |
| `/map` | **Map** (phones): the current trip's map, day by day |
| `/trips` | **My trips**: create (2-step wizard, from the "Plan a new trip" card, there also with no trips), edit, filter by status and delete |
| `/trips/:id/studio` | **Trip Studio**: route and logistics, daily agenda and map; the budget is its own page, in the sidebar, and the trip is edited from My trips. Each flight, stay or activity can have alternative options, compared in a side panel (optional) |
| `/trips/:id/scenarios` | **Scenarios** (optional): complete versions of the trip compared side by side, each one exportable as a PDF |
| `/trips/:id/calendar` | **Calendar**: day / 3-day / week / month views with drag & drop (see "Calendar: dragging and conflicts") and conflict detection. Every view opens on today if it falls within the trip, else on the trip's first day; a date in the URL is kept only inside the trip |
| `/trips/:id/budget` | **Budget**: categories, limits, bookings, pending payments and currencies |

## Calendar: dragging and conflicts

- **Dragging** (day, 3 days and week; `CalendarPage.startDrag`): a press on a plan becomes a drag only after the pointer moves 6 px, so a click never moves anything. While dragging, the plan stays faded in place and a ghost shows where it would land, with its new time (and the day, when it changes). It snaps to quarter hours, keeps its duration and changes day across the columns; near the top or bottom edge the grid scrolls. Escape cancels, and a drop outside the trip is refused. Mouse and pen only: touch scrolls. The keyboard is unchanged (Enter opens a plan). The month view keeps the CDK drag between days.
- **Day header:** the time grid is its own stacking context (`isolation: isolate`), so events (lanes, hover, selection) never paint over the sticky header of days.
- **Conflicts** (`findConflicts` in `@atlas/domain`): two plans clash when one starts before the other has finished. Starting right when another ends is fine, and there is no minimum length. A plan without an end time is a single moment. A journey over several days covers all of it. Plans that both have a time zone are compared as real instants (a stay that ends in Bucharest at 11:00 and a train in Zurich at 18:15 do not clash); if either has none, wall-clock times are compared.
- **A car's pick-up and drop-off** (`rentalEvents`) are markers too, with the car icon and the colours of journeys; a click opens the rental. The phone agenda and Home's "Today" card list them by their time. They never raise a conflict.
- **Check-in and check-out** are markers, not plans: in the day, 3 days and week views they are a thin line drawn over the plans without taking a lane (dashed for the usual time), with a label (hotel icon, time, name) just below it, in the hour it marks; the label goes under the plans, so it never covers a plan's title, and the line's tooltip still names it. The time is the one of the daily agenda (both read `stayEvents`). They never raise a conflict and never block a time when adjusting.
- **Lanes and columns** (`layoutDay`): overlapping plans share the column in lanes, and each one widens into the lanes on its right that nothing uses while it lasts. In the day and 3-day views a day outside the trip is half as wide as a trip day.
- **Conflict notices** (desktop): between the toolbar and the grid, outside the part that scrolls, one per conflict of the days shown, each with its "Adjust times" button.
- **Adjust times** (`resolveConflicts`, `AtlasStore.resolveConflicts`): moves each plan to the first free slot at or after its start, keeping its duration; booked plans and journeys never move. Journeys that left on an earlier day take this day too (until their arrival, or all of it). A plan that would end after midnight is not moved: it stays where it was, and the toast says there is no free slot that day ("Times adjusted, except …" or "no plan was moved"), never "Times adjusted" alone.
- **Conflict text** (`conflictMessage`): when the first plan ends on another day, it says so: "… ends on Sun 11 at 01:05 …".

## Journeys with stops

A journey can stop on the way (a flight with a layover), or join several cities in one booking (Madrid → Lisbon → Porto). Its legs are `ItineraryItem.segments` (`TransportSegment` in `@atlas/domain`, `segments.ts`), only when there are two or more; a direct journey has none, as before.

- **The journey's own fields** (origin, arrival place, dates, times and zones) always come from its first and last legs (`withSegments`, called by `AtlasStore.saveItem` after `withZones`), so the budget, the PDF and everything else that reads a plan keeps working.
- **Form** (`ItemFormDialog` with `JourneyLegsComponent`; logic in `features/planner/journey-legs.ts`): a journey is edited by legs, not stops. On top only the title, the mode and the detail; then the list of legs, each with from, to, departure and arrival (day and time) and its real duration through the zones. A single leg looks like a plain journey; with several, each leg has its carrier and number, labelled by mode (airline and flight number, operator and train number, company and line for a bus, a generic "Number / reference" otherwise).
  - "Add leg" (flight, train, bus and ferry only; a car (or taxi) is one leg, and switching to one joins the legs: `mergedLeg`) starts where the previous leg arrives, on its arrival day. Between two legs, a line "Layover in {place} · {duration}" ("Escala", "Escală") with "I leave the airport" (station for a train or a bus, port for a ferry).
  - The plan's day, times, origin and arrival place are no longer fields: they come from the first and last legs (`journeyFields`). Arrival days are inferred from the times and zones until the user picks one; each arrival must follow its departure, and each leg leave after the previous one lands (`legsCheck`). At most 8 legs (`MAX_SEGMENTS`).
  - The arrival destination is deduced from the last leg's place (`arrivalDestination`): the nearest destination within 50 km, otherwise the destination of the arrival day. "Arrives in: Lisbon · Change" under the legs lets the user pick another one, or none.
- **"I leave the airport"** is saved as `leaveAirport` on the leg that lands at the stop. That stop is free time (`layovers(item)[i].free`): `busyIntervals` leaves it out, so `findConflicts` and "Adjust times" ignore it, and a plan there (a visit to Zurich during a 12-hour stop) is fine. A stop spent at the airport keeps the traveller busy, like the rest of the journey.
- **Daily agenda:** each stop is a context row ("Layover in Zurich · 08:00–20:00 · you leave the airport"; the station or the port by mode, `leaveStopLabel`); a free one has a "+" that opens the plan form on that day, at the landing time, at the stop's place (and in the destination nearby, if the scenario has one). The journey's row, in the agenda and in Route & logistics, lists its stops (`layoverSummary`).
- **Calendar:** one block per leg; a free stop is a faint band behind the plans that takes no lane (double click on it still creates a plan); a stop at the airport is a faint dashed block that takes its lane. Dragging any leg moves the whole journey by the same time (`moveItem` moves every leg). The month view's tooltip, the phone agenda and the inspector show the whole way (`routeLabel`: "Madrid → Frankfurt → Tokyo · 2h layover in Frankfurt").
- **Map:** one arc per leg and a pin at each stop. **PDF and Home's Today card:** "via Frankfurt" after the journey (`viaLabel`).
- **Comparisons:** choosing an option for a journey with stops changes its price and provider, never its times (`applyAlternative`). Moving the trip's dates moves every leg (`shiftScenario`).

## Scrolling and dialogs

- **Date and time fields** (`shared/date-field.component.ts`, `shared/time-field.component.ts`; formats in `shared/date-time-input.ts`): every form uses them instead of the browser's native inputs, which follow the browser's language, not the app's.
  - Dates read "14/05/2027" in Spanish and Romanian and "05/14/2027" in English; times are 24-hour in every language, like the rest of the app. The value stays an ISO date or "HH:mm".
  - Both can be typed ("3/6/27", "930", "21.15"); a complete date or time takes effect as it is typed, and leaving the field shows it in the language's format (what cannot be read is dropped).
  - The button (or Alt+↓) opens a calendar (arrows by day and week, Page Up/Down by month, Home/End to the week's ends; weeks start on Monday in Spanish and Romanian, Sunday in English; days outside `min`/`max` disabled: only a stay's check-in and a rental's pick-up are kept within the trip, and their check-out and drop-off until the morning after its last day; payment due dates, usually before the trip, and the trip's own dates take any day; a plan's day is picked from the trip's days) or a list of quarter hours (starting at the usual time of the field, e.g. 15:00 for a check-in). Escape closes only the picker. They float in a CDK overlay; on phones days and times are 44 px targets. No date library.
- **Splitters** (`ResizeHandleDirective`, between Trip Studio's panel and its map, and the calendar and its map): 14 px wide with the resize cursor, starting at the panel's edge and reaching into the map, so the panel's scrollbar stays free to drag. Below 1200 px there is none.
- **One scrollbar per screen.**
  - Most pages scroll as a whole.
  - Trip Studio layout by width: wider than 1200 px, panel and map side by side with the splitter; 1100–1200 px, a 360 px panel beside a sticky map, and the page scrolls; below 1100 px, the map on top (360 px) and the panel at full width below it.
  - Trip Studio (wider than 1200px) and Calendar are exactly the window's height, minus the bottom bar on phones. Only their panels or the time grid scroll inside.
  - `.main` clips sideways with `overflow-x: clip` rather than `hidden`: `hidden` would make it a second vertical scroller.
- **Dialogs and drawers** use `app-modal` (`shared/dialog/modal.component.ts`), which has three parts. When the content is taller than the window, the header and the actions stay in view and only the body scrolls, with a thin scrollbar.
  - **Header:** the title, plus `modal-top` above it and `modal-tabs` below it (e.g. the plan type).
  - **Body:** everything else.
  - **Footer:** the element marked `modal-actions`. A form's buttons live there, outside the `<form>`, and submit it with `[attr.form]="formId"` (`dialogFormId()`). Inside `@if`, the footer must be the only root element of its block so it reaches the slot.
- **Words used everywhere.** The accommodation of a trip is a "stay" in English ("Accommodation" only as the budget category), "alojamiento" in Spanish and "cazare" in Romanian. A journey's stop on the way is a "layover" ("escala", "escală"); the route's stops are "destinations". The active scenario is "ACTIVE" on every screen. Forms submit with "Add …" when they create and "Save changes" when they edit. The trip shows "Under way" from its first day to its last (`AtlasStore.statusLabel`).
- **Small labels** (the eyebrow above a dialog or page title, a card's kicker) only say what the title doesn't:
  - a new element's form shows where it goes: its destination, else the trip (with the scenario when there are several; `formContext` in `features/planner/form-context.ts`);
  - an edit form shows the action above the element's name ("Edit plan"); a page shows its trip, a count or a status;
  - no label repeats the title, the tab or the button that opened it, and no hint repeats its field.
- **While a dialog is open** (`DialogService`), the page does not scroll and hides its scrollbar, padded by the same width so nothing moves. The backdrop then darkens and blurs the whole window evenly; the overlay panel has no background of its own.
- **On phones** (below 768px), a dialog is a bottom sheet: full width, anchored to the bottom edge, up to the full height. Its actions stay at the bottom, above the safe area (`env(safe-area-inset-bottom)`). Drawers are bottom sheets too, as tall as their content.
- **⋯ menus** (`appMenu`, `shared/menu.directive.ts`) float in a CDK overlay anchored to their trigger (the `aria-haspopup="menu"` button beside them): above everything, so no scrolling table or card clips them, below the trigger or above it when there is no room, and following it when a panel scrolls. Style them with selectors that do not depend on where they sit in the page (`.menu-pane > .menu` resets the old in-place offsets). An open menu closes on any press outside it (caught in the capture phase, so rows and cards that stop their clicks do not hide it: on another row, an empty part of the panel, the map, a scrollbar), on scrolling the page or a panel, and when the browser tab is hidden; Escape (`appClickOutside` on the wrapper) closes it and returns the focus to its trigger. The press that closes it is not also a click on what lies underneath, except on another ⋯ button, which opens its own menu.

## Maps

`TripMapComponent` (`map/trip-map.component.ts`) draws every map: Trip Studio, the calendar and the previews on Home and the trip cards.

- **Provider:** Stadia Maps (`map/map-provider.ts`). Raster tiles in the Alidade Smooth style, with the attribution Stadia requires (Stadia Maps, OpenMapTiles, OpenStreetMap). The website is authorized by its domain, with no key; `localhost` works as is. The tiles join the map only once it is framed on the trip, so no request goes to a starting view nobody sees.
- **When the service refuses:** a failed tile is fetched again to read why. A spent quota (429), a domain or key not allowed (401/403) or no connection hides the tiles on every map and shows a notice saying which; pins and routes stay.
- **Place search** (`core/geocoding.service.ts`, `shared/place-search.component.ts`): the offline list of cities at once, then Stadia's autocomplete after a 450 ms pause, from 3 characters, one request at a time, cached per language and text. A refusal shows its reason under the offline cities and pauses the searches (five minutes for the quota, the session for the domain).
  - **In the app's language:** Stadia is asked with `lang` (es, ro, en) and names places in it ("Zúrich", "Ámsterdam"). The offline cities carry their English, Spanish and Romanian names and are found by any of them.
  - **Countries** always come from their ISO 3166-1 code through `Intl.DisplayNames` (`countryName`), so "CH" reads "Suiza" in Spanish and "Elveția" in Romanian, for Stadia's results and the offline ones alike. Stadia's own name is the fallback when a result has no code.
  - **One suggestion per place:** a Stadia result for a city already offered offline (same place, same name in any spelling, `samePlace` and `foldName`) is left out.
- **API key (native app):** `npm run build`, `start` and `watch` go through `scripts/ng.mjs`, which passes the `STADIA_API_KEY` environment variable to the build as a constant. Unset, no key is sent (the website). It is never written in the repository: see [docs/deployment.md](../docs/deployment.md), "Maps and place search".

- **Never past the world:** the map can't be dragged beyond the world's edges (`maxBounds`), and its lowest zoom is the one where the world still covers the whole map, worked out again whenever the map changes size. No grey bands show above, below or beside it.
- **Framing:** Trip Studio frames the chosen day's places (its destination, stay and plans, with both ends of a journey), and the calendar frames the chosen day's destination and plans. A map framed before it had a size (a tab or panel laid out late) frames again once it has one. The right side keeps more room, because labels sit to the right of their pins.
- **Previews** (Home's featured trip, the trip cards): no controls, quieter colours, and the required credits as one compact line in the corner ("© Stadia Maps, OpenMapTiles, OpenStreetMap", no links: the preview is inside a link). The trip cards frame at zoom 6 at most (`previewMaxZoom`), where the style shows only the main places, so a small picture carries few labels. Label-free styles exist (Stamen backgrounds) but would add a fourth credit (Stamen Design) to the line.
- **Pins:** the marker is a point on the place itself. The dot is centred on it and the label starts beside the dot, so neither the dot's size (smaller when zoomed out) nor the label's height moves it. A plan's pin shows its type (a plane for a flight, a train, a fork for food…, from `itemIcon`); a stay shows a bed, a car's pick-up or drop-off a car, and a stop its number.

## Phones

Phones are windows **below 768 px** wide (`max-width: 767.98px` in the stylesheets, `MOBILE_QUERY` and the `Viewport` service in `core/viewport.ts` in code). From 768 px up the desktop layouts are unchanged.

**The idea:** the desktop is for planning (Trip Studio, Scenarios, Budget); a phone is for using the trip while travelling (today's plans, the map of the day, the calendar, the expenses). Planning stays possible on a phone, reached from Home.

Checked at 390×844, 360×740 and 768 px with Android Chrome emulation (touch, mobile mode), in en/es/ro, with a trip under way, a long trip and one without places.

- **Same margins everywhere:** pages have a 16px side margin (`--page-gutter`), and the cards on a page are 12px apart (`--card-gap`). Both are set in `styles/_utilities.scss`.
- **Touch targets:** buttons, icon buttons, tabs, selects, menu items and checkbox rows are at least 44×44px.
- **Fields:** inputs, selects and textareas use 16px text, so the phone doesn't zoom in when one is tapped.
- **Text size:** `text-size-adjust: 100%` (with its prefixes, in `styles.scss`) turns off the browser's automatic text sizing, which on Android changed text sizes while the address bar showed and hid. No font size depends on the window's height or width.
- **Action buttons:**
  - **Main action** ("+", or "Create trip" on Home): a button marked `collapse-mobile` becomes a round floating button at the bottom right, 16px above the bottom bar, in the same place on every page. Pages leave room for it after their last content.
  - **Secondary actions**: on the title line, on its right. The heading is a grid: the eyebrow, then the title with those actions, then the subtitle at full width.
  - **Desktop headings** carry no button for what the sidebar or a card already gives: Home and My trips create trips from the "Plan a new trip" card, Scenarios from the "New scenario" card, and Budget has "Add expense" beside the expenses' search and filters. Phones keep those floating buttons.
  - **Budget's trip currency** is a card under "Upcoming confirmed payments" (both on phones too): "TRIP CURRENCY", "EUR · Euro" and a "Change" link like "Limits" that opens the currency dialog. On desktop that right column ends level with the chart card, the payments card (at most three payments) taking any spare height. On phones every block of the page is `--card-gap` apart, the four figures are as tall as each other, and the scenarios wrap under their label instead of being cut.
- **Bottom bar (five entries):** Home · Map · Calendar · Budget · the user's avatar, which opens Settings directly (signing out is there). My trips, Trip Studio and Scenarios are not in it: Home leads to them. It sits above the safe area, and `.main` is padded by its height (`--bottom-bar`), so it never covers the end of a page.
- **Home:**
  - while the current trip is under way, a "Today" card on top (`features/dashboard/today-card.component.ts`): today's plans with their times, the ones already started greyed, and the next plan: marked "Next" in the list when it is there, written below only when it is not (later than the rows shown, or on a later day). Tapping it opens the calendar's agenda on today;
  - "Open trip" on the featured trip, and tapping a trip card, open its Trip Studio and make it the current trip;
  - under the featured trip, buttons to its Scenarios and its calendar; each trip card has a ⋯ menu with Trip Studio, Scenarios and Calendar;
  - "See all" opens My trips.
- **Map** (`/map`, `features/map/map.page.ts`): the current trip's day strip, and below it the chosen day's map, with its places and plans framed by the same logic as Trip Studio (`StudioState.dayFit`). Tapping a marker shows a card with the plan (time, title, place, price) and an Edit button, above the map's attribution. A trip without places shows a message instead of a world map; with no trip at all, a button leads to My trips. The page is exactly the window's height, so nothing scrolls under a finger on the map. The chosen day is in the URL (`?day=`).
- **Dialogs and drawers** are bottom sheets (see "Scrolling and dialogs"); the alternatives panel too.
- **Tables become cards:**
  - **Scenarios:** the comparison shows one card per scenario, with the same figures.
  - **Budget:** each expense is a card with its concept (wrapping, never cut), category, date ("No date" for a general expense), total, status and menu. The four figures sit in a 2×2 grid, and the search and the two filters go under the title, one per line at full width, so "All categories" and "All statuses" are never cut.
  - **My trips:** the filter tabs scroll sideways with no visible bar. An edge with hidden tabs fades out (`ScrollEdgesDirective`), so it shows that it scrolls. Each card has its picture on top, with the status on the left and the edit and delete buttons on the right, clear of the title.
- **Day strip** (`shared/day-strip.component.ts`): the trip's days in a row that scrolls sideways, the chosen one highlighted and kept in view (it scrolls smoothly to follow a new choice), a dot on days with plans. Trip Studio, the Map page and the calendar use it.

### Trip Studio on phones

Planning only: the map and the budget have their own pages in the bottom bar. The two tabs keep the desktop order: Route & logistics, then Daily agenda (the agenda is still the one open at first).

- **Heading:** the trip's name with an edit button, then a compact scenario picker (a select, plus a button to the Scenarios page) instead of the scenario bar.
- **Daily agenda:** the day strip, then the chosen day's plans as cards (time and type, title, details, price, the booked mark, a menu). Tapping a card opens it for editing; the floating button adds a plan to that day. Journeys, check-ins and check-outs, and a car's pick-up and drop-off are lighter dashed cards: tapping one opens it in Route & logistics.
- **Route & logistics:** the same legs and stops as on the desktop; the stops are compact cards with the ⋯ menu on the title line. Tapping a stay, a car rental or a journey opens it for editing, tapping a stop opens its first day; the floating button adds a destination.
- **No dragging or resizable panels** on phones.

### Calendar on phones

- **Views:** Agenda (the default) and Month. Day, 3 days, Week and the map are desktop only; crossing the width switches the view.
- **Agenda:** the day strip, then the chosen day's plans as a list, the start in the time column and below it only the end ("Until 14:00") and the place; a check-in or a pick-up shows only its place. A journey over several days shows on each of them ("leaves", "on the way", "arrives"). Schedule conflicts are marked in the list, with the notice and its "Adjust times" button above it. Tapping a plan opens it for editing; the floating button adds a plan to the chosen day. Titles wrap instead of being cut.
- **Month:** the seven days across, one row per week of the month, dots for each day's plans. Tapping a day opens its agenda.
- **Swipes** (`shared/swipe.directive.ts`): a sideways swipe over the agenda shows the next day (to the left) or the previous one (to the right), within the trip's days; over the month, the next or previous month. The new day or month slides in from that side, and the day strip scrolls to keep the chosen day in view. Only clearly sideways moves count (at least 56 px, 1.6 times more sideways than up or down, under 0.8 s). The listeners are passive, so vertical scrolling is untouched, and touches that start on the day strip are left to it.
- **No dragging.** The phone styles are in `calendar-mobile.scss`.

## PDF export

Each scenario's menu on the Scenarios page has **Export PDF**. A dialog asks whether to include prices (on by default), then the PDF is made in the browser; nothing goes through the server.

The PDF is a **summary**: a 20-day trip fits in two A4 pages.

- **Header**: the trip and scenario names, the dates (with the number of days on the line below) and the travelers; with prices, the total and the price per person.
- **Route**: each visit on its own, in date order, with its nights ("Bucharest (1 night) → Brașov (4 nights) → Bucharest (2 nights)"); a destination whose stays are split by another stop's counts once per run of stays (`routeStops`). A stop is marked as a day trip when it is flagged as one, or when it has no nights but has something planned other than transport.
- **Day by day**: everything dated, one row per day with something to show (empty days are left out, and each keeps its day number), plus a last row, **General expenses**, for plans without a date. Each row has the date, the place and one line per element, in time order: journeys with their time (and their stops, "via Basel"), check-ins and check-outs ("15:00 Check-in · Central Apartment"), a car's pick-up and drop-off, and every activity, meal and other plan, booked or not (those without a time go last).

  A check-out or drop-off the morning after the trip still gets its row. There is no cost per day: the costs are in the cost summary.

  The general expenses row names each expense by its concept, always, with its category in brackets unless it is "Other" ("City tax (Accommodation)"; `generalExpenseLabel`).

  Each line is measured in points with the font's real glyph widths (`font-metrics.ts`, generated from `public/fonts` by `scripts/font-metrics.mjs`); a line longer than the column wraps onto as many lines as it needs (`wrappedLines`), never cut: a PDF has no other way to show it whole. Booked lines (confirmed or paid) are written in bold green and end with " *" (`BOOKED_MARK`), so they show printed in black and white too; the note under the table reads "* Booked". The note and the table's last row form one unbreakable block, so the note never starts a page on its own.
- **Stays**: a compact list with the name, place, dates and nights, **Booked** when it is booked, and with prices its total as the budget counts it (per night × nights × rooms, or the whole-stay price; the confirmed amount once booked).
- **Costs**: with prices, a summary by category (booked, not booked, total) plus the price per person. The footnote explains that the total is what is booked plus what is still to book.
- **Never included**: notes, the options a comparison didn't choose, the scenario description, and booking details (provider, confirmation code, payments).
- **Language and look**: texts, dates and amounts follow the active language (`scenarios.export.*`). The PDF uses the app's palette and fonts, DM Sans and Manrope, as static TTFs under `public/fonts/` with their OFL licences. They also cover Romanian.
- **Code** (`features/scenarios/export/`):
  - `scenario-report.ts` builds the summary as plain translated data, and owns the day table's column widths. It is unit-tested: the booked mark, with and without prices, empty days, busy days, layover names, repeated visits, and what must be left out.
  - `scenario-pdf.ts` lays it out with [pdfmake](https://pdfmake.github.io/docs/). pdfmake and the fonts load only on the first export (a lazy chunk of about 250 kB gzipped), so they stay out of the initial bundle.
- **Delivery**: `core/file-export.service.ts` (`FileExport`) downloads the file, or shares it with the system share sheet where the browser can share files. For a Capacitor app, provide a replacement that writes the file with `@capacitor/filesystem` and opens it with `@capacitor/share`:

  ```ts
  { provide: FileExport, useClass: CapacitorFileExport }
  ```

  The dialog only calls `canShare`, `share` and `download`, so it needs no changes.

## Architecture

```
src/app/          (entities and business rules: `@atlas/domain` in packages/domain, shared with the API)
  core/      cross-cutting services (auth: local, API and the dispatcher; API URL, token and interceptor; toasts, geocoding, layout preferences, image resizing) and i18n
  data/      repository interfaces, their HTTP and IndexedDB implementations and the selector; demo account, sample data and local storage (development only)
  state/     AtlasStore (single source of truth built on Signals) and TripSync (repository calls, write queue)
  map/       reusable Leaflet map component
  shared/    icons, pipes, dialogs, place search, and loading / error states
  features/  account (sign-in, registration, settings with profile and account status), dashboard, trips, studio, scenarios, alternatives, calendar, budget, planner (shared dialogs), not-found
src/assets/i18n/
  en.json    every UI text, keyed by screen
```

- **Trip** is the aggregate the store works with; it is stored as separate resources (trip, scenarios, plans, expenses, see "Data layer"). Each **Scenario** has its own route (`Destination`), stays (`Stay`), plans (`ItineraryItem`) and comparisons (`AlternativeGroup` / `Alternative`). `Day`s are derived from the trip dates and the stays.
- **Reservation** and **Payment** live on the trip and point to a scenario and an item. That is why duplicating a scenario never duplicates bookings or payments.
- Bookings only change through an explicit action. Deleting a booked plan, stay, car rental, destination or scenario requires explicitly choosing "… and booking record". Atlas doesn't connect to providers: it only deletes its own record and never cancels a real booking. A booked comparison can't switch to another option, and "Adjust times" never moves booked plans. A booked line counts in the budget at its confirmed amount, even if the plan's estimated price changes later.
- Scenarios compare whole trips; Trip Studio compares the options of a single item. A trip can be planned end to end with one scenario and no alternatives: both are optional tools.
- Components only read signals from `AtlasStore` and call its methods. Every change creates a new `Trip`, shown at once and saved in the background, so switching scenario, choosing an alternative or moving a plan in the calendar is reflected at once in the itinerary, map, calendar and budget.
- **Convert into a stay** (menu of a plan of type "Other" with a day, in the daily agenda and on Budget; never on a general expense; `PlannerActions.convertToStay`, `AtlasStore.convertItemToStay`): the stay form opens filled in from the plan. It takes the dates and times, the place, and the price as entered × quantity as a total for the whole stay. Saving replaces the plan with the stay in one change, and its booking and payments move to the stay. A plan with a comparison asks first, because its options are dropped. `tripChanges` saves the stay, then moves the booking, then deletes the plan.
- **General expenses** (plans without a date: travel insurance, an eSIM, a city tax…; `isGeneralExpense` in `@atlas/domain`): rows of the same expenses table on Budget, at the end, with "No date" in the Date column and their concept and category like the rest; the category filter has a "No date" option. Budget's "Add expense" creates only these (plans with a day come from Trip Studio): `PlannerActions.addExpense` opens `ItemFormDialog` in its `general` mode, a centered dialog (a bottom sheet on a phone) with the concept, the category, the unit price and currency (with the conversion), the quantity (1 by default), notes and "Already booked?"; no type tabs, day, times, place or destination. The category is saved in `ItineraryItem.category` and counts in the budget (`itemCategory`): a city tax can count as accommodation. Opening an undated row opens the same short form; a row with a day opens the full plan form. A plan given a day in the full form loses its category. They never show in the agenda, the calendar or the map. In the same table a transport shows the icon of its mode, as in the agenda (`BudgetPage.lineIcon`, `itemIcon`).
- **Car rentals** (`Rental`, `Scenario.rentals`; `rentals.ts` in `@atlas/domain`): a car picked up at a stop and dropped off later, edited in Route & logistics.
  - **Form** (`RentalFormDialog`, `PlannerActions.editRental`): a centered dialog (a bottom sheet on a phone) with the car, the company, a "Pick-up" block (place, day, time) and a "Drop-off" block ("Drop it off where I pick it up", checked by default, else its place; day, time), the price per day or for the whole rental with its currency (and the conversion), notes, and "Already booked?" with the booking section. Times left blank show the usual 10:00 as a reference. The stop is only asked when it is not known (adding from a stop sets it). The footer shows the days and the total as the budget counts them.
  - **Days** (`rentalDays`): 24-hour blocks from the pick-up, in real time (each end in its zone, from its place or else its stop: `withRentalZones`), rounded up, at least one; without both times, the days between the dates. 10:00 → 10:00 three days later is 3 days; 10:01 is 4.
  - **Budget:** a Transport line, "3 days" or "Whole rental", with the car icon. Comparisons of rentals are priced per day (`rentalDayPrice`); choosing an option makes the rental per day.
  - **Agenda, calendar, Today and map:** the pick-up and drop-off are context rows and markers, never conflicts, at their time (the usual one marked approximate). The map of the day shows a car pin at each place.
  - **Car journeys are "Transfer"** in the transport form (taxi, Uber, a hotel transfer; the stored mode is still `car`), so they are not mistaken for a rental. Each mode has its own examples in the title and details fields (`shared.itemForm.examples.transport.*`).
  - **Convert into a car rental** (menu of a car journey (a transfer) with a day, in Route & logistics and on Budget; `PlannerActions.convertToRental`, `AtlasStore.convertItemToRental`): the rental form filled in from the journey (its days and times, where it leaves from, and the price as entered × quantity as a total). Saving replaces the journey, moving its booking and payments, in the same order as "Convert into a stay".
- **Stay prices** (`stayTotal`, `stayUnits`, `stayRooms` in `@atlas/domain`): "Per night" is the price per night and room × nights × rooms; "Whole stay" is the total price, never multiplied (the form calls it "Total price" and hides the rooms, which are saved as 1). The budget line reads "3 nights × 2 rooms" or "Whole stay". Comparisons of stays are priced per night (for every room of a stay per night); choosing an option makes the stay per night. Stays saved before as a total per room keep their total: migration `*_stay_total_whole_stay` (and `withStayTotal` for local data) made their price price × rooms, with one room.
- **Route & logistics** (Trip Studio's first tab; `routeLogistics` in `features/studio/route-logistics.ts`, `StudioState.logistics`): the route as legs and stops.
  - **Legs:** "Getting there" before the first stop, "A → B" before each next one, and "Way home" at the end, each with its journeys or "Add transport" (with the distance from the stop before). A new journey there is a transport with no type tabs (`ItemFormData.types`), leaving from the stop before (`origin`), on the stop's first day.
  - **Stops:** a card with the dates and nights (each night once, even when two stays overlap), its stays (dates, nights, rooms, check-in and check-out times with the usual ones marked approximate when not set, price, booked mark, options, ⋯ menu), its car rentals (car and company, pick-up → drop-off dated like the other rows, "FRI 14 · 10:00 → SAT 15 · 10:00", then the days and places, price, booked mark, options, ⋯ menu: edit, booking, options, delete; a rental without a stop goes to the stop of its pick-up day; a later stop it still covers shows a discreet "Car rented in {stop}" line, with no price or menu, that selects the rental: `RouteStop.carried`, counting a stop it is dropped off in on its first day only when the drop-off is within 50 km), "Add stay" and "Add car rental", and its local journeys (a day trip, the bus back). The stop's menu adds a local journey, edits the destination, adds another visit or removes it. Desktop: rows select (map); phones: rows open for editing. Stops are dragged by their number.
  - **Dragging stays and journeys** (desktop, CDK drag-drop; on phones and with the keyboard the forms do the same: a stay's destination, a journey's "Arrives in … · Change"):
    - each stay and journey row has a grip that shows on hover; while one is dragged, the stops (for a stay) or the legs (for a journey) that can take it are outlined, and the one under the pointer filled; the panel scrolls near its edges (`cdkScrollable`), and Escape cancels;
    - a stay dropped on another stop belongs to that destination (`AtlasStore.moveStayTo`), with a discreet warning when its dates are outside that visit's;
    - a journey dropped on a leg (also from a stop's local journeys or the way home) arrives in that leg's destination, set by hand (`AtlasStore.pinJourneyToLeg`, `ItineraryItem.pinnedLeg`, migration `*_pinned_leg`): it stays in that leg whatever its date, and the connected-journeys rule never moves it. "Arrives in … · Change" in its form sets the same mark; choosing the deduced destination again clears it.
  - **A city visited twice** (Bucharest 11–12 July, Brașov, then Bucharest again 16–18 July) is two destinations, each a stop with its own dates (`shared/destination-visits.ts`). "Add another visit" in the stop's menu (`AtlasStore.addVisit`) adds the same city right after the original, without stays or plans (it can be dragged elsewhere); its stays are then moved to it in their form, where lists name each visit by its dates (`destinationLabels`: "Bucharest · 16–18 Jul", or "Bucharest (2)" while it has none). Journeys and plans pointing at either visit go to the one that covers their date (`visitForDate`; a visit without stays takes the gap its place in the route leaves), and a journey arriving in that city goes to the visit nearest its arrival day (`arrivalDestination`).
  - **Connected journeys** travel together: a journey that leaves, the day another one arrives and not before it, from within 30 km of where it arrived (a flight to Charleroi, then the bus from Charleroi airport to Ghent) goes with it to the leg, or the way home, where the last one arrives. Only through a place that is not a stop: a journey arriving within 30 km of a stop of the route belongs to that stop's leg and ends the chain (Ghent → Bruges by train, then Bruges → Breskens by bus, when Bruges and Breskens are stops, are two legs). A journey placed in a leg by hand is never moved.
  - **Which journey goes where:** only dated transport (a journey without a date is a general expense, on Budget). On the trip's last day: the way home; on or before its destination's first day: that stop's leg (the flight and the taxi from the airport); later: the stop's local journeys; without a destination, the stop of its day. A stop's dates come from its stays, or from its dated plans (never the flight home).
- **Daily agenda** (second tab): activities, food and other dated plans, created and edited there (its form offers those three types). Journeys, check-ins/check-outs and a car's pick-up/drop-off show as thin context rows with their time and "Edit in Route & logistics", which opens the route tab with that row selected; they have no menu or price there. "Convert into a stay" stays in the menu of its "Other" plans.
- **New stay dates:** "Add stay" in a stop starts when its last stay ends (or on its first day) and checks out when the route leaves its destination (or the trip ends), always at least one night later; check-out can be the morning after the last day of the trip.
- **Stays on the same night** (`overlappingStays`, `stayOverlapMessage` in `@atlas/domain`, `StayOverlapNoticeComponent`): two stays of a scenario that share a night show a warning in Route & logistics and on Budget ("«A» and «B» share 2 nights (16–17 May)"). It is not a schedule conflict; a check-out on the day of the next check-in shares no night.
- **Prices in the trip currency.** A plan or stay priced in another currency is converted to the trip's when saved, with the exchange rates of that moment (`priceInTripCurrency`, `itemInTripCurrency` / `stayInTripCurrency` in `@atlas/domain`, applied by `AtlasStore.saveItem` / `saveStay`).
  - That converted price is the plan's price: the agenda, calendar, Trip Studio, cards and every total use only it.
  - The price as entered and the rate used are kept (`ItineraryItem.costOriginal`, `Stay.nightlyRateOriginal`).
  - **Forms:** before saving, the plan and stay forms show the equivalent ("25 € ≈ 27 US$ when saved"). Editing shows the price as entered, to correct it; saving it unchanged keeps the earlier rate, and a changed price is converted again with today's.
  - **Budget:** a converted line shows, in small type under its total, the total and the price as entered ("54 US$ · 50 €").
  - **New trip currency:** every plan and stay is priced again from what was entered (`repriceScenario`), with today's rates. A price entered in the new currency gets back its exact amount and loses its original.
  - Choosing an option of a comparison replaces the plan's price with the option's, and drops the original. Bookings and payments keep their own currency; budget totals convert them with the rates, as before.
  - A currency stays "in use" while a price was entered in it, so it can still be converted again.
- Totals are converted to the trip currency with exchange rates you can edit from Budgets.
- **Currencies.** Eight ship with the app. In the trip currency dialog (Budgets) users can add any ISO 4217 code with its rate, change it, or remove it while no trip uses it (`AtlasStore.addCurrency` / `removeCurrency`, `currenciesInUse` in `@atlas/domain`).
  - Names and symbols of added currencies come from `Intl.DisplayNames` and `Intl.NumberFormat` in the active language.
  - Every currency select lists `AtlasStore.currencyOptions`: the built-in ones, the added ones, and any a trip already uses.
- **Time zones.** Every time is the local time of its place. Destinations and plans store their IANA zone (`Destination.timeZone`, `ItineraryItem.startZone` / `endZone`), derived offline from the coordinates with `@photostructure/tz-lookup`. A transport also stores its `origin`. Durations, arrival days and plan moves are computed with Luxon (`packages/domain/src/timezones.ts`). Trips saved before zones existed are migrated when the app opens.
- **Arrival day of a transport.** It starts as the first day on which the arrival time comes after the departure (`inferArrivalDate`), but that is only a guess. A flight with a layover, for example San José 9 Jul 15:50 → Bucharest 11 Jul 01:05 (24 h 15 min), arrives a day later.
  - The user can pick the day, and any day that gives a positive duration of up to 72 hours is accepted (`arrivalDayIssue`, `MAX_JOURNEY_MINUTES`).
  - Only an arrival before the departure (the form's time error) or a journey over 72 hours is flagged, with its reason and the closest valid day to switch to.
  - Journeys over several days show in the calendar (week and month) and in the PDF on each day: leaves, on the way, arrives.
- All routes render on the client (`RenderMode.Client`): the data lives in the browser and Leaflet needs the DOM.

## Internationalization

The app is available in **English** (base language), **Spanish** and **Romanian**, managed with [Transloco](https://jsverse.gitbook.io/transloco).

- **Choosing the language**: the selector is in Settings (and at the top of the sign-in and registration screens). The first language is the saved choice, otherwise the browser's language if it is English, Spanish or Romanian, otherwise English. The choice is saved in `localStorage` and sets `<html lang>`. Switching applies at once, without reloading.
- **Texts**: `src/assets/i18n/en.json`, `es.json` and `ro.json`, with the same keys per screen: `home.*`, `trips.*`, `studio.*`, `scenarios.*`, `calendar.*`, `budget.*`, `auth.*`, `account.*`, `notFound.*` and `shared.*` (including `shared.states.*` for loading and error states). Templates use the `transloco` pipe; code outside templates (store, toasts, domain labels) uses `t()` from `core/i18n/locale.ts`. A unit test checks that the three files have exactly the same keys and parameters, and that Romanian uses comma-below ș/ț.
- **Plurals**: `plural()` and the `plural` pipe pick the form with `Intl.PluralRules` and read it from `shared.plural.<key>.{one,few,other}`. Romanian uses all three (`1 noapte`, `3 nopți`, `20 de nopți`); in English and Spanish `few` repeats `other`.
- **Formatting** follows the active locale: `en-US` → `$4,270`, `Jul 16, 2027`; `es-ES` → `4270 €`, `16 jul 2027`; `ro-RO` → `4.270 EUR`, `16 iul. 2027`. Times always use the 24-hour clock (`15:00`) in every language. The active language is a signal, so templates, computed values and the document title update immediately.
- **Loading**: English ships in the bundle; Spanish and Romanian are fetched from `assets/i18n/` the first time they are used.
- **Adding another language**: add `src/assets/i18n/<lang>.json` with the same keys, then register it with its locale in `LANGUAGES` and its own name in `LANGUAGE_NAMES` (`core/i18n/locale.ts`).

Sample trips are data, not UI, so they stay in English (whatever the interface language) in `data/seed.ts` (development builds only). When the demo user claims trips saved before accounts existed, old Spanish samples are swapped for the current English ones.

The design follows the Figma Make prototype (*Atlas Studio Travel Planner*): night blue `#17324D`, teal `#18A999`, sand `#E8D9BD` and ivory `#F7F5F0`, with DM Sans and Manrope.
