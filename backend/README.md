# Atlas Studio API

NestJS + Prisma + SQL Server, with Swagger (OpenAPI) to document and try the API. Phase 1: structure and health check. Phase 2: database schema and initial migration. No business endpoints yet.

## Requirements

- Node.js 24 (npm 12).
- SQL Server reachable over TCP (SQL Server Express locally: `localhost:1433`, database `AtlasStudio`, login `atlas_app`).

## Getting started

Dependencies are installed once, from the **repository root** (npm workspaces: `frontend`, `backend`, `packages/domain`):

```bash
npm install                 # in the repository root
cd backend
cp .env.example .env        # then write the real password of atlas_app in .env
npm run prisma:deploy       # creates the tables (applies prisma/migrations)
npm run start:dev           # http://localhost:3000/api, reloads on changes
```

| Script | What it does |
| --- | --- |
| `npm run start:dev` | Builds the shared domain, generates the Prisma client and starts the API in watch mode |
| `npm run build` | Same build steps once, output in `dist/` |
| `npm start` | Runs the built API (`node dist/main.js`) |
| `npm run prisma:generate` | Regenerates the Prisma client after editing `prisma/schema.prisma` |
| `npm run prisma:migrate` | Development: creates a migration from the schema changes and applies it (`prisma migrate dev`, uses a temporary shadow database, so the login needs `dbcreator`) |
| `npm run prisma:deploy` | Applies pending migrations without creating new ones (`prisma migrate deploy`) |

## Configuration (`.env`)

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | — (required) | `sqlserver://localhost:1433;database=AtlasStudio;user=atlas_app;password=…;trustServerCertificate=true` |
| `PORT` | `3000` | HTTP port |
| `CORS_ORIGIN` | `http://localhost:4200` | Origins allowed to call the API (comma-separated) |

`.env` is ignored by git; `.env.example` is the template. Variables already set in the environment take precedence over the file.

## Database

Twelve tables mapped from `@atlas/domain`: User, Preferences, Trip, Scenario, Destination, Stay, ItineraryItem, AlternativeGroup, Alternative, Reservation, Payment and Task. Diagram and design decisions: [docs/diagrams/er.md](../docs/diagrams/er.md).

- Composition deletes in cascade (deleting a trip or an account removes everything in it); other references are `NO ACTION` foreign keys, because SQL Server forbids several cascade paths to one table.
- Reservation and Payment belong to the trip. Value objects (Money, GeoPoint, Budget…) are columns. Expense is derived and not stored.
- `prisma/migrations/*_init/migration.sql` ends with two CHECK constraints added by hand (a comparison or booking targets exactly one plan or stay); keep hand-written SQL at the end of a migration when Prisma cannot express it.

## Endpoints

- `GET /api/health`: `200 {"status":"ok","database":"up"}` when SQL Server answers a query, `503 {"status":"error","database":"down"}` otherwise (the reason is logged by the API).
- Swagger UI: `http://localhost:3000/api/docs` (OpenAPI JSON at `/api/docs-json`).

Every request body is validated against its DTO class (class-validator); unknown fields are rejected.

## Structure

```
backend/
  prisma/schema.prisma     data model (SQL Server)
  prisma/migrations/       SQL migrations, applied in order
  prisma.config.ts         Prisma CLI configuration (reads DATABASE_URL)
  src/
    main.ts                bootstrap: /api prefix, CORS, validation, Swagger
    app.module.ts
    env.ts                 loads .env with Node's built-in loader
    prisma/                PrismaService (Prisma client with the mssql driver adapter), global module
    health/                GET /api/health
    generated/prisma/      generated Prisma client (ignored by git)
```

## Shared domain

The entities and business rules live in `packages/domain` (`@atlas/domain`), used by both the frontend and this API, so they are written and tested once. The API imports the built package (`packages/domain/dist`, built by `npm run build` / `start:dev`). On the server, texts come out as their translation keys and formatting uses en-US, until the API plugs in its own translations with `configureDomainI18n`.
