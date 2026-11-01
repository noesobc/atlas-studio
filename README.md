# Atlas Studio

A visual travel planner: organize trips, compare itineraries and manage budgets. Built for independent travelers and small agencies.

Angular 22 (standalone components, Signals, Reactive Forms), Angular CDK (drag & drop, dialogs), Leaflet + OpenStreetMap, IndexedDB and Transloco.

## Getting started

```bash
npm install
npm start            # http://localhost:4200
npm test             # unit tests (Vitest)
npm run build        # production build
```

On first run the app loads sample trips (Amalfi Coast with three scenarios, Lisbon, Tokyo, Copenhagen and Moldova). You can restore them from the user menu (⋯ in the sidebar).

## Modules

| Route | Module |
| --- | --- |
| `/` | **Home**: next trip with a route map, countdown, tasks and financial summary |
| `/trips` | **My trips**: create (2-step wizard), edit, filter and delete |
| `/trips/:id/studio` | **Trip Studio**: route and stays, daily agenda, map and budget. Each flight, stay or activity can have alternative options, compared in a side panel (optional) |
| `/trips/:id/scenarios` | **Scenarios** (optional): complete versions of the trip compared side by side |
| `/trips/:id/calendar` | **Calendar**: day / 3-day / week / month views with drag & drop and conflict detection |
| `/trips/:id/budget` | **Budgets**: categories, limits, bookings, pending payments and currencies |

## Architecture

```
src/app/
  core/      cross-cutting services (toasts, geocoding, layout preferences) and i18n
  domain/    entities and pure business logic (budget, scenarios, dates, money, time zones)
  data/      IndexedDB, repository and sample data
  state/     AtlasStore: single source of truth built on Signals
  map/       reusable Leaflet map component
  shared/    icons, pipes, dialogs and place search
  features/  dashboard, trips, studio, scenarios, alternatives, calendar, budget, planner (shared dialogs)
src/assets/i18n/
  en.json    every UI text, keyed by screen
```

- **Trip** is the persisted aggregate (one document per trip in IndexedDB). Each **Scenario** has its own route (`Destination`), stays (`Stay`), plans (`ItineraryItem`) and comparisons (`AlternativeGroup` / `Alternative`). `Day`s are derived from the trip dates and the stays.
- **Reservation** and **Payment** live on the trip and point to a scenario and an item. That is why duplicating a scenario never duplicates bookings or payments.
- Bookings only change through an explicit action. Deleting a booked plan, stay, destination or scenario requires explicitly choosing "… and booking record". Atlas doesn't connect to providers: it only deletes its own record and never cancels a real booking. A booked comparison can't switch to another option, and "Adjust times" never moves booked plans. A booked line counts in the budget at its confirmed amount, even if the plan's estimated price changes later.
- Scenarios compare whole trips; Trip Studio compares the options of a single item. A trip can be planned end to end with one scenario and no alternatives: both are optional tools.
- Components only read signals from `AtlasStore` and call its methods. Every change creates a new `Trip` and saves it, so switching scenario, choosing an alternative or moving a plan in the calendar is reflected at once in the itinerary, map, calendar and budget.
- Amounts keep their currency (`Money`). Totals are converted to the trip currency with exchange rates you can edit from Budgets.
- **Time zones.** Every time is the local time of its place. Destinations and plans store their IANA zone (`Destination.timeZone`, `ItineraryItem.startZone` / `endZone`), derived offline from the coordinates with `@photostructure/tz-lookup`. A transport also stores its `origin`. Durations, arrival days and plan moves are computed with Luxon (`domain/timezones.ts`). Trips saved before zones existed are migrated when the app opens.
- All routes render on the client (`RenderMode.Client`): the data lives in the browser and Leaflet needs the DOM.

## Internationalization

English is the base language. Texts are managed with [Transloco](https://jsverse.gitbook.io/transloco):

- **Texts**: `src/assets/i18n/en.json`, with keys per screen: `home.*`, `trips.*`, `studio.*`, `scenarios.*`, `calendar.*`, `budget.*` and `shared.*` (navigation, dialogs, forms, labels, plurals). Templates use the `transloco` pipe; code outside templates (store, toasts, domain labels) uses `t()` from `core/i18n/locale.ts`. Templates contain no hard-coded UI text.
- **Plurals**: `plural()` and the `plural` pipe (`core/i18n/plural.ts`) pick the form with `Intl.PluralRules` for the active locale and read it from `shared.plural.<key>.<category>` (`one`, `other`, and `few` for languages that need it).
- **Formatting**: numbers, money and dates use the active locale (`en-US`: `$4,270`, `Jul 16, 2027`, `Jul 16 – 26, 2027`). Times stay in 24-hour `HH:mm`.
- **Adding a language** (e.g. Spanish or Romanian):
  1. Copy `en.json` to `src/assets/i18n/es.json` (or `ro.json`) and translate the values. Add the `few` form under `shared.plural.*` for Romanian.
  2. Add the language and its locale to `LANGUAGES` in `src/app/core/i18n/locale.ts` (`es: 'es-ES'`, `ro: 'ro-RO'`).
  3. Switch with `TranslocoService.setActiveLang('es')`. English ships in the bundle; other languages are loaded from `assets/i18n/` when activated, and the formatting pipes follow the active language.

Sample trips are data, not UI, so they are written in English in `data/seed.ts`. Installs that still had the earlier Spanish samples get the English ones once (seed v4); the user's own trips are left untouched.

The design follows the Figma Make prototype (*Atlas Studio Travel Planner*): night blue `#17324D`, teal `#18A999`, sand `#E8D9BD` and ivory `#F7F5F0`, with DM Sans and Manrope.
