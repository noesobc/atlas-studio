# Atlas Studio: entity-relationship diagram

PostgreSQL schema (on Neon) defined in [`backend/prisma/schema.prisma`](../../backend/prisma/schema.prisma) (migrations in `backend/prisma/migrations/`), derived from the entities in `@atlas/domain` ([`packages/domain/src/models.ts`](../../packages/domain/src/models.ts)).

- **Solid line:** composition, with cascade delete. Deleting the parent deletes its children.
- **Dashed line:** reference, with a `NO ACTION` foreign key. The referenced row cannot be deleted while rows still use it.

```mermaid
erDiagram
  User ||--o{ Trip : "owns"
  User ||--o| Preferences : "has"
  User ||--o{ ExchangeRate : "sets"

  Trip ||--|{ Scenario : "contains"
  Trip ||--o{ Reservation : "contains"
  Trip ||--o{ Payment : "contains"
  Trip ||--o{ Task : "contains"

  Scenario ||--o{ Destination : "contains"
  Scenario ||--o{ Stay : "contains"
  Scenario ||--o{ Rental : "contains"
  Scenario ||--o{ ItineraryItem : "contains"
  Scenario ||--o{ AlternativeGroup : "contains"
  AlternativeGroup ||--|{ Alternative : "offers"

  Destination ||..o{ Stay : "hosts"
  Destination |o..o{ Rental : "picked up in"
  Destination |o..o{ ItineraryItem : "takes place in"
  ItineraryItem |o..o{ AlternativeGroup : "decided in"
  Stay |o..o{ AlternativeGroup : "decided in"
  Rental |o..o{ AlternativeGroup : "decided in"
  AlternativeGroup }o..o| Alternative : "chosen option"

  Scenario ||..o{ Reservation : "refers to"
  ItineraryItem |o..o{ Reservation : "books"
  Stay |o..o{ Reservation : "books"
  Rental |o..o{ Reservation : "books"
  Alternative |o..o{ Reservation : "booked option"
  Reservation ||..o{ Payment : "paid with"

  User {
    varchar id PK
    varchar email UK "normalized"
    varchar name
    text avatar "data URL, nullable"
    timestamp createdAt
    timestamp deactivatedAt "nullable"
    timestamp passwordChangedAt "older tokens are rejected, nullable"
    varchar passwordAlgorithm "PasswordHash"
    int passwordIterations "PasswordHash"
    varchar passwordSalt "PasswordHash"
    varchar passwordHash "PasswordHash"
  }
  Preferences {
    varchar userId PK, FK
    varchar currentTripId "no FK"
    bit sidebarCollapsed
  }
  ExchangeRate {
    varchar userId PK, FK
    char code PK "ISO 4217, e.g. RON"
    decimal rate "units per 1 EUR, > 0"
  }
  Trip {
    varchar id PK
    varchar ownerId FK
    varchar name
    varchar country
    date startDate
    date endDate
    int travelers
    varchar currency "CurrencyCode"
    decimal budgetTarget "Budget"
    decimal budgetLimitStay "Budget: one budgetLimit* per category, nullable"
    varchar status "planning | confirmed | finished"
    text coverImage "nullable"
    varchar activeScenarioId "no FK"
    varchar primaryScenarioId "no FK"
    timestamp createdAt
    timestamp updatedAt
  }
  Scenario {
    varchar id PK
    varchar tripId FK
    int position
    varchar name
    varchar description
    varchar sourceScenarioId "no FK, nullable"
    timestamp createdAt
  }
  Destination {
    varchar id PK
    varchar scenarioId FK
    int position "route order"
    varchar name
    float lat
    float lng
    varchar country "nullable"
    varchar notes "nullable"
    bit dayTrip
    varchar timeZone "IANA, nullable"
  }
  Stay {
    varchar id PK
    varchar scenarioId FK
    int position
    varchar destinationId FK
    varchar name
    date checkIn
    date checkOut
    char checkInTime "HH:mm, nullable"
    char checkOutTime "HH:mm, nullable"
    decimal nightlyRateAmount "Money, trip currency"
    varchar nightlyRateCurrency "Money, trip currency"
    decimal nightlyRateOriginalAmount "OriginalPrice, nullable"
    varchar nightlyRateOriginalCurrency "OriginalPrice, nullable"
    decimal nightlyRateExchangeRate "OriginalPrice, nullable"
    varchar priceMode "night | total, default night"
    int rooms "default 1; always 1 for a total"
    varchar address "nullable"
    float locationLat "GeoPoint, nullable"
    float locationLng "GeoPoint, nullable"
    varchar notes "nullable"
  }
  Rental {
    varchar id PK
    varchar scenarioId FK
    int position
    varchar destinationId FK "nullable"
    varchar name "the car"
    varchar provider "nullable"
    varchar pickupName "Place: pickup*, nullable"
    date pickupDate
    char pickupTime "HH:mm, nullable"
    varchar pickupZone "IANA, nullable"
    varchar dropoffName "Place: dropoff*, nullable (same place)"
    date dropoffDate "CHECK: not before pickupDate"
    char dropoffTime "HH:mm, nullable"
    varchar dropoffZone "IANA, nullable"
    varchar priceMode "day | total, default day (CHECK)"
    decimal priceAmount "Money, trip currency"
    varchar priceCurrency "Money, trip currency"
    decimal priceOriginalAmount "OriginalPrice, nullable"
    varchar priceOriginalCurrency "OriginalPrice, nullable"
    decimal priceExchangeRate "OriginalPrice, nullable"
    varchar notes "nullable"
  }
  ItineraryItem {
    varchar id PK
    varchar scenarioId FK
    int position
    varchar type "transport | activity | food | other"
    varchar title
    date date "nullable"
    char startTime "nullable"
    char endTime "nullable"
    date endDate "nullable"
    varchar startZone "nullable"
    varchar endZone "nullable"
    varchar originName "Place: origin*, nullable"
    varchar destinationId FK "nullable"
    varchar locationName "Place: location*, nullable"
    decimal costAmount "Money, trip currency"
    varchar costCurrency "Money, trip currency"
    decimal costOriginalAmount "OriginalPrice, nullable"
    varchar costOriginalCurrency "OriginalPrice, nullable"
    decimal costExchangeRate "OriginalPrice, nullable"
    int quantity
    varchar category "nullable: budget category of a general expense (CHECK)"
    varchar transportMode "nullable: flight, train, bus, car, ferry, other"
    jsonb segments "nullable: legs of a journey with stops (2 to 8)"
    boolean pinnedLeg "default false: in its destination's leg, set by hand"
    varchar subtitle "nullable"
    varchar notes "nullable"
  }
  AlternativeGroup {
    varchar id PK
    varchar scenarioId FK
    int position
    varchar kind "transport | stay | rental | activity"
    varchar title
    varchar itineraryItemId FK "CHECK: exactly one of the three, matching kind"
    varchar stayId FK "CHECK: exactly one of the three, matching kind"
    varchar rentalId FK "CHECK: exactly one of the three, matching kind"
    varchar selectedAlternativeId FK "nullable"
    bit decided
  }
  Alternative {
    varchar id PK
    varchar groupId FK
    int position
    varchar title
    varchar provider
    varchar details
    decimal priceAmount "Money"
    varchar priceCurrency "Money"
    char startTime "nullable"
    char endTime "nullable"
    varchar duration "nullable"
    float rating "nullable"
    varchar url "nullable"
    float locationLat "GeoPoint, nullable"
    float locationLng "GeoPoint, nullable"
  }
  Reservation {
    varchar id PK
    varchar tripId FK
    varchar scenarioId FK
    varchar itineraryItemId FK "CHECK: exactly one of the three"
    varchar stayId FK "CHECK: exactly one of the three"
    varchar rentalId FK "CHECK: exactly one of the three"
    varchar alternativeId FK "nullable"
    varchar provider
    varchar confirmationCode "nullable"
    decimal amount "Money"
    varchar currency "Money"
    timestamp createdAt
  }
  Payment {
    varchar id PK
    varchar tripId FK
    varchar reservationId FK
    varchar concept
    decimal amount "Money"
    varchar currency "Money"
    date dueDate "nullable"
    varchar dueLabel "nullable"
    timestamp paidAt "nullable"
  }
  Task {
    varchar id PK
    varchar tripId FK
    int position
    varchar title
    bit done
    date due "nullable"
  }
```

## Decisions

- **Reservation and Payment hang from Trip.**
  - They point at a scenario and at a plan, stay or car rental, and nothing inside the scenario points back at them. That is why duplicating a scenario never duplicates bookings or payments.
  - In the domain, the target is `targetType` + `targetId`. In the database it is three foreign keys (`itineraryItemId`, `stayId` and `rentalId`) with a CHECK that requires exactly one of them (`num_nonnulls(...) = 1`). `AlternativeGroup` works the same way, and a second CHECK ties its `kind` to the column used: transport and activity → `itineraryItemId`, stay → `stayId`, rental → `rentalId`. The migration `*_rentals` recreated both CHECKs by hand.
  - `Payment` only stores `reservationId`, as in the domain, and reaches the scenario and the plan through its booking.
- **Why some references do not cascade.** Only composition cascades. A reference such as `Reservation` → `Scenario`, `Stay`, `Rental` or `ItineraryItem` is `NO ACTION`, so removing a plan, a stay, a rental or a scenario never deletes a booking as a side effect. The API deletes the dependent rows first, in one transaction, as the app already does with "… and booking record". Deleting a trip or an account removes everything at once: PostgreSQL checks `NO ACTION` at the end of the statement, after the cascades have removed the bookings too.
- **Pointers to a child.** `selectedAlternativeId` is a foreign key that allows nulls only so a comparison can be inserted before its options.
  - `Trip.activeScenarioId` and `primaryScenarioId` have no foreign key: the app saves a trip before a new scenario it points at, and falls back to the first scenario if the pointer is missing. Deleting a scenario through the API moves them to the first remaining one.
  - `currentTripId` and `sourceScenarioId` have no foreign key either: if the trip or the original scenario is deleted, the value simply stops being used.
- **Value objects are columns, not tables:**
  - `Money` → `<name>Amount` + `<name>Currency`;
  - `GeoPoint` → `<name>Lat` / `<name>Lng`;
  - `Place` → `<name>Name` / `Lat` / `Lng`;
  - `Budget` → `budgetTarget` + `budgetLimit<Category>`;
  - `PasswordHash` → `password*`.
- **`ExchangeRates` is a table, `ExchangeRate`: one row per user and currency.** The key is (`userId`, `code`), and `rate` is the units of that currency per 1 EUR.
  - Currencies are any ISO 4217 code, so users can add their own; a fixed column per currency could not hold them.
  - No rows means the default rates. A built-in currency without a row uses its default.
  - CHECK constraints in the migration require an upper-case three-letter code and a rate greater than 0.
  - The migration that created the table copied the old `rate*` columns of `Preferences` before dropping them.
- **Types:**
  - `ISODate` → `date`; `TimeOfDay` → `char(5)` (`HH:mm`); timestamps → `timestamp(3)` holding UTC.
  - Money and rates → `numeric`; short texts → `varchar(n)` (UTF-8); photos as data URLs → `text`.
  - Enumerations (status, kinds) are short strings validated by the API, as in `@atlas/domain`. Currencies are ISO 4217 codes in `varchar(3)` or `char(3)`.
  - Emails are stored in lower case, so their unique index works even though PostgreSQL compares case-sensitively.
- **The order** of the domain's lists (route, plans, options, tasks) is stored in `position`.
- **`Rental` is a table of its own** (a car rental: pick-up and drop-off, price per day or in total), not a plan: it has two ends, is charged in 24-hour blocks (`rentalDays` in `@atlas/domain`), and its pick-up and drop-off are markers like a stay's check-in, never conflicts. CHECKs require `priceMode` in (`day`, `total`), each place complete or empty, the three original-price columns together, and `dropoffDate >= pickupDate`. A removed stop only unlinks its rentals (`destinationId` becomes null).
- **`Expense` is not stored.** It is the budget line (`BudgetLine`) computed from plans, stays, rentals and bookings.
- **`Task` is a table too.** `Trip.tasks` (the checklist on Home) is trip data and would be lost without one.
