# Atlas Studio: diagrama entidad-relación

Esquema de SQL Server definido en [`backend/prisma/schema.prisma`](../../backend/prisma/schema.prisma) (migración inicial `20261129120755_init`), derivado de las entidades de `@atlas/domain` ([`packages/domain/src/models.ts`](../../packages/domain/src/models.ts)).

- **Línea continua:** composición, con borrado en cascada. Borrar el padre borra los hijos.
- **Línea discontinua:** referencia, con FK `NO ACTION`. No se puede borrar lo referenciado mientras haya filas que lo usen.

```mermaid
erDiagram
  User ||--o{ Trip : "posee"
  User ||--o| Preferences : "tiene"

  Trip ||--|{ Scenario : "contiene"
  Trip ||--o{ Reservation : "contiene"
  Trip ||--o{ Payment : "contiene"
  Trip ||--o{ Task : "contiene"
  Trip |o..o| Scenario : "activeScenarioId / primaryScenarioId"

  Scenario ||--o{ Destination : "contiene"
  Scenario ||--o{ Stay : "contiene"
  Scenario ||--o{ ItineraryItem : "contiene"
  Scenario ||--o{ AlternativeGroup : "contiene"
  AlternativeGroup ||--|{ Alternative : "ofrece"

  Destination ||..o{ Stay : "se aloja en"
  Destination |o..o{ ItineraryItem : "ocurre en"
  ItineraryItem |o..o{ AlternativeGroup : "se decide en"
  Stay |o..o{ AlternativeGroup : "se decide en"
  AlternativeGroup }o..o| Alternative : "opción elegida"

  Scenario ||..o{ Reservation : "se refiere a"
  ItineraryItem |o..o{ Reservation : "reserva"
  Stay |o..o{ Reservation : "reserva"
  Alternative |o..o{ Reservation : "opción reservada"
  Reservation ||..o{ Payment : "se paga con"

  User {
    varchar id PK
    nvarchar email UK "normalizado"
    nvarchar name
    nvarchar avatar "data URL, nullable"
    datetime2 createdAt
    datetime2 deactivatedAt "nullable"
    varchar passwordAlgorithm "PasswordHash"
    int passwordIterations "PasswordHash"
    varchar passwordSalt "PasswordHash"
    varchar passwordHash "PasswordHash"
  }
  Preferences {
    varchar userId PK, FK
    varchar currentTripId "sin FK"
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
    decimal budgetLimitStay "Budget: budgetLimit* por categoría, nullable"
    varchar status "planning | confirmed | finished"
    nvarchar coverImage "nullable"
    varchar activeScenarioId FK "nullable"
    varchar primaryScenarioId FK "nullable"
    datetime2 createdAt
    datetime2 updatedAt
  }
  Scenario {
    varchar id PK
    varchar tripId FK
    int position
    nvarchar name
    nvarchar description
    varchar sourceScenarioId "sin FK, nullable"
    datetime2 createdAt
  }
  Destination {
    varchar id PK
    varchar scenarioId FK
    int position "orden de la ruta"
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
    varchar itineraryItemId FK "CHECK: exactamente uno de los dos"
    varchar stayId FK "CHECK: exactamente uno de los dos"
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
    varchar itineraryItemId FK "CHECK: exactamente uno de los dos"
    varchar stayId FK "CHECK: exactamente uno de los dos"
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

## Decisiones

- **Reservation y Payment cuelgan de Trip.**
  - Apuntan a un escenario y a un plan o estancia, y nada dentro del escenario apunta a ellas. Por eso duplicar un escenario no duplica reservas ni pagos.
  - En el dominio, el objetivo es `targetType` + `targetId`. En la base de datos son dos FK (`itineraryItemId` y `stayId`) con un CHECK que obliga a rellenar exactamente una. Lo mismo vale para `AlternativeGroup`.
  - `Payment` solo guarda `reservationId`, como en el dominio, y llega al escenario y al plan a través de su reserva.
- **Por qué hay referencias sin cascada.** SQL Server no admite dos caminos de cascada hacia la misma tabla. Por ejemplo, `Reservation` ya se borra desde `Trip`, así que no puede borrarse también desde `Scenario`. Las referencias son `NO ACTION`: el API borra antes lo que depende, como ya hace la app al eliminar "… y el registro de reserva". Al borrar un viaje o una cuenta, todo se elimina de una vez.
- **Punteros a un hijo.** `activeScenarioId`, `primaryScenarioId` y `selectedAlternativeId` son FK que admiten nulos solo para poder insertar el padre antes que sus hijos, porque SQL Server no tiene restricciones diferidas.
  - `currentTripId` y `sourceScenarioId` no tienen FK: si el viaje o el escenario original se borran, el valor simplemente deja de usarse.
- **Objetos de valor como columnas, no como tablas:**
  - `Money` → `<nombre>Amount` + `<nombre>Currency`;
  - `GeoPoint` → `<nombre>Lat` / `<nombre>Lng`;
  - `Place` → `<nombre>Name` / `Lat` / `Lng`;
  - `Budget` → `budgetTarget` + `budgetLimit<Categoría>`;
  - `PasswordHash` → `password*`;
  - `ExchangeRates` → `rate<Moneda>`.
- **Tipos:**
  - `ISODate` → `date`; `TimeOfDay` → `char(5)` (`HH:mm`); las marcas de tiempo → `datetime2`.
  - Las enumeraciones (moneda, estado, tipos) son cadenas cortas que valida el API, porque Prisma no admite enums en SQL Server.
- **El orden** de las listas del dominio (ruta, planes, opciones, tareas) se guarda en `position`.
- **`Expense` no se guarda.** Es la línea de presupuesto (`BudgetLine`) calculada a partir de planes, estancias y reservas.
- **`Task` es una tabla más.** No estaba en la lista pedida, pero `Trip.tasks` (la lista de tareas de Home) es un dato del viaje y sin tabla se perdería.
