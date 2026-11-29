# Atlas Studio: entity-relationship diagram

SQL Server schema defined in [`backend/prisma/schema.prisma`](../../backend/prisma/schema.prisma) (migrations in `backend/prisma/migrations/`), derived from the entities in `@atlas/domain` ([`packages/domain/src/models.ts`](../../packages/domain/src/models.ts)).

- **Solid line:** composition, with cascade delete. Deleting the parent deletes its children.
- **Dashed line:** reference, with a `NO ACTION` foreign key. The referenced row cannot be deleted while rows still use it.

```mermaid
erDiagram
  User ||--o{ Trip : "owns"
  User ||--o| Preferences : "has"

  Trip ||--|{ Scenario : "contains"
  Trip ||--o{ Reservation : "contains"
  Trip ||--o{ Payment : "contains"
  Trip ||--o{ Task : "contains"

  Scenario ||--o{ Destination : "contains"
  Scenario ||--o{ Stay : "contains"
  Scenario ||--o{ ItineraryItem : "contains"
  Scenario ||--o{ AlternativeGroup : "contains"
  AlternativeGroup ||--|{ Alternative : "offers"

  Destination ||..o{ Stay : "hosts"
  Destination |o..o{ ItineraryItem : "takes place in"
  ItineraryItem |o..o{ AlternativeGroup : "decided in"
  Stay |o..o{ AlternativeGroup : "decided in"
  AlternativeGroup }o..o| Alternative : "chosen option"

  Scenario ||..o{ Reservation : "refers to"
  ItineraryItem |o..o{ Reservation : "books"
  Stay |o..o{ Reservation : "books"
  Alternative |o..o{ Reservation : "booked option"
  Reservation ||..o{ Payment : "paid with"

  User {
    varchar id PK
    nvarchar email UK "normalized"
    nvarchar name
    nvarchar avatar "data URL, nullable"
    datetime2 createdAt
    datetime2 deactivatedAt "nullable"
    datetime2 passwordChangedAt "older tokens are rejected, nullable"
    varchar passwordAlgorithm "PasswordHash"
    int passwordIterations "PasswordHash"
    varchar passwordSalt "PasswordHash"
    varchar passwordHash "PasswordHash"
  }
  Preferences {
    varchar userId PK, FK
    varchar currentTripId "no FK"
    bit sidebarCollapsed
    decimal rateEUR "ExchangeRates: rateEUR … rateMDL, nullable"
  }
  Trip {
    varchar id PK
    varchar ownerId FK
    nvarchar name
    nvarchar country
    date startDate
    date endDate
    int travelers
    varchar currency "CurrencyCode"
    decimal budgetTarget "Budget"
    decimal budgetLimitStay "Budget: one budgetLimit* per category, nullable"
    varchar status "planning | confirmed | finished"
    nvarchar coverImage "nullable"
    varchar activeScenarioId "no FK"
    varchar primaryScenarioId "no FK"
    datetime2 createdAt
    datetime2 updatedAt
  }
  Scenario {
    varchar id PK
    varchar tripId FK
    int position
    nvarchar name
    nvarchar description
    varchar sourceScenarioId "no FK, nullable"
    datetime2 createdAt
  }
  Destination {
    varchar id PK
    varchar scenarioId FK
    int position "route order"
    nvarchar name
    float lat
    float lng
    nvarchar country "nullable"
    nvarchar notes "nullable"
    bit dayTrip
    varchar timeZone "IANA, nullable"
  }
  Stay {
    varchar id PK
    varchar scenarioId FK
    int position
    varchar destinationId FK
    nvarchar name
    date checkIn
    date checkOut
    char checkInTime "HH:mm, nullable"
    char checkOutTime "HH:mm, nullable"
    decimal nightlyRateAmount "Money"
    varchar nightlyRateCurrency "Money"
    nvarchar address "nullable"
    float locationLat "GeoPoint, nullable"
    float locationLng "GeoPoint, nullable"
    nvarchar notes "nullable"
  }
  ItineraryItem {
    varchar id PK
    varchar scenarioId FK
    int position
    varchar type "transport | activity | food | other"
    nvarchar title
    date date "nullable"
    char startTime "nullable"
    char endTime "nullable"
    date endDate "nullable"
    varchar startZone "nullable"
    varchar endZone "nullable"
    nvarchar originName "Place: origin*, nullable"
    varchar destinationId FK "nullable"
    nvarchar locationName "Place: location*, nullable"
    decimal costAmount "Money"
    varchar costCurrency "Money"
    int quantity
    varchar transportMode "nullable"
    nvarchar subtitle "nullable"
    nvarchar notes "nullable"
  }
  AlternativeGroup {
    varchar id PK
    varchar scenarioId FK
    int position
    varchar kind "transport | stay | activity"
    nvarchar title
    varchar itineraryItemId FK "CHECK: exactly one of the two"
    varchar stayId FK "CHECK: exactly one of the two"
    varchar selectedAlternativeId FK "nullable"
    bit decided
  }
  Alternative {
    varchar id PK
    varchar groupId FK
    int position
    nvarchar title
    nvarchar provider
    nvarchar details
    decimal priceAmount "Money"
    varchar priceCurrency "Money"
    char startTime "nullable"
    char endTime "nullable"
    nvarchar duration "nullable"
    float rating "nullable"
    nvarchar url "nullable"
    float locationLat "GeoPoint, nullable"
    float locationLng "GeoPoint, nullable"
  }
  Reservation {
    varchar id PK
    varchar tripId FK
    varchar scenarioId FK
    varchar itineraryItemId FK "CHECK: exactly one of the two"
    varchar stayId FK "CHECK: exactly one of the two"
    varchar alternativeId FK "nullable"
    nvarchar provider
    nvarchar confirmationCode "nullable"
    decimal amount "Money"
    varchar currency "Money"
    datetime2 createdAt
  }
  Payment {
    varchar id PK
    varchar tripId FK
    varchar reservationId FK
    nvarchar concept
    decimal amount "Money"
    varchar currency "Money"
    date dueDate "nullable"
    nvarchar dueLabel "nullable"
    datetime2 paidAt "nullable"
  }
  Task {
    varchar id PK
    varchar tripId FK
    int position
    nvarchar title
    bit done
    date due "nullable"
  }
```

## Decisions

- **Reservation and Payment hang from Trip.**
  - They point at a scenario and at a plan or stay, and nothing inside the scenario points back at them. That is why duplicating a scenario never duplicates bookings or payments.
  - In the domain, the target is `targetType` + `targetId`. In the database it is two foreign keys (`itineraryItemId` and `stayId`) with a CHECK that requires exactly one of them. `AlternativeGroup` works the same way.
  - `Payment` only stores `reservationId`, as in the domain, and reaches the scenario and the plan through its booking.
- **Why some references do not cascade.** SQL Server does not allow two cascade paths to the same table. For example, `Reservation` is already deleted from `Trip`, so it cannot also be deleted from `Scenario`. References are `NO ACTION`: the API deletes the dependent rows first, as the app already does with "… and booking record". Deleting a trip or an account removes everything at once.
- **Pointers to a child.** `selectedAlternativeId` is a foreign key that allows nulls only so a comparison can be inserted before its options, because SQL Server has no deferred constraints.
  - `Trip.activeScenarioId` and `primaryScenarioId` have no foreign key: the app saves a trip before a new scenario it points at, and falls back to the first scenario if the pointer is missing. Deleting a scenario through the API moves them to the first remaining one.
  - `currentTripId` and `sourceScenarioId` have no foreign key either: if the trip or the original scenario is deleted, the value simply stops being used.
- **Value objects are columns, not tables:**
  - `Money` → `<name>Amount` + `<name>Currency`;
  - `GeoPoint` → `<name>Lat` / `<name>Lng`;
  - `Place` → `<name>Name` / `Lat` / `Lng`;
  - `Budget` → `budgetTarget` + `budgetLimit<Category>`;
  - `PasswordHash` → `password*`;
  - `ExchangeRates` → `rate<Currency>`.
- **Types:**
  - `ISODate` → `date`; `TimeOfDay` → `char(5)` (`HH:mm`); timestamps → `datetime2`.
  - Enumerations (currency, status, kinds) are short strings validated by the API, because Prisma does not support enums on SQL Server.
- **The order** of the domain's lists (route, plans, options, tasks) is stored in `position`.
- **`Expense` is not stored.** It is the budget line (`BudgetLine`) computed from plans, stays and bookings.
- **`Task` is a table too.** `Trip.tasks` (the checklist on Home) is trip data and would be lost without one.
