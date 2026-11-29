# Atlas Studio API

NestJS + Prisma + SQL Server, with Swagger (OpenAPI) to document and try the API. Phase 1: structure only (health check, no business endpoints yet).

## Requirements

- Node.js 24 (npm 12).
- SQL Server reachable over TCP (SQL Server Express locally: `localhost:1433`, database `AtlasStudio`, login `atlas_app`).

## Getting started

Dependencies are installed once, from the **repository root** (npm workspaces: `frontend`, `backend`, `packages/domain`):

```bash
npm install                 # in the repository root
cd backend
cp .env.example .env        # then write the real password of atlas_app in .env
npm run start:dev           # http://localhost:3000/api, reloads on changes
```

| Script | What it does |
| --- | --- |
| `npm run start:dev` | Builds the shared domain, generates the Prisma client and starts the API in watch mode |
| `npm run build` | Same build steps once, output in `dist/` |
| `npm start` | Runs the built API (`node dist/main.js`) |
| `npm run prisma:generate` | Regenerates the Prisma client after editing `prisma/schema.prisma` |

## Configuration (`.env`)

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | — (required) | `sqlserver://localhost:1433;database=AtlasStudio;user=atlas_app;password=…;trustServerCertificate=true` |
| `PORT` | `3000` | HTTP port |
| `CORS_ORIGIN` | `http://localhost:4200` | Origins allowed to call the API (comma-separated) |

`.env` is ignored by git; `.env.example` is the template. Variables already set in the environment take precedence over the file.

## Endpoints

- `GET /api/health`: `200 {"status":"ok","database":"up"}` when SQL Server answers a query, `503 {"status":"error","database":"down"}` otherwise (the reason is logged by the API).
- Swagger UI: `http://localhost:3000/api/docs` (OpenAPI JSON at `/api/docs-json`).

Every request body is validated against its DTO class (class-validator); unknown fields are rejected.

## Structure

```
backend/
  prisma/schema.prisma     data model (SQL Server); no models yet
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
