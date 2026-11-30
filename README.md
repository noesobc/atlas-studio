# Atlas Studio

A visual travel planner: organize trips, compare itineraries and manage budgets.

| Folder | Contents |
| --- | --- |
| [`frontend/`](frontend/) | Angular 22 app (see [frontend/README.md](frontend/README.md)) |
| [`backend/`](backend/) | API: NestJS + Prisma + SQL Server (see [backend/README.md](backend/README.md)) |
| [`packages/domain/`](packages/domain/) | `@atlas/domain`: entities and business rules shared by both |
| [`docs/`](docs/) | Setup guide, security notes and diagrams |

## Quick start

Needs Node.js 24 and SQL Server with a login for the API. **Setting it all up on a new machine, SQL Server included: [docs/getting-started.md](docs/getting-started.md).**

The repository is an npm workspace: install everything once from the root.

```bash
npm install                        # in the repository root

cd backend
cp .env.example .env               # set the atlas_app password and a JWT_SECRET
npm run prisma:deploy              # creates the database and its tables
npm run start:dev                  # http://localhost:3000/api (Swagger at /api/docs, development only)

cd ../frontend
npm start                          # http://localhost:4200
```

In development, `demo@atlas.studio` / `atlas-demo` signs in to a local demo account with sample trips that works without the API. Every other account is stored in SQL Server through the API.

## Tests

```bash
cd frontend && npm test            # unit tests (Vitest)
cd backend && npm run test:e2e     # end-to-end tests against AtlasStudio_Test
```

## Documentation

| Document | Contents |
| --- | --- |
| [docs/getting-started.md](docs/getting-started.md) | Setup from scratch: SQL Server, API, frontend, tests, production build, troubleshooting |
| [backend/README.md](backend/README.md) | Configuration, authentication, errors, endpoints, booking rules, database, e2e tests |
| [frontend/README.md](frontend/README.md) | Accounts, data layer, architecture, internationalization |
| [docs/security.md](docs/security.md) | Security measures (rate limit, Helmet, Swagger only in development), known limitations and the plan for httpOnly cookies |
| [docs/diagrams/er.md](docs/diagrams/er.md) | Entity-relationship diagram of the database and its design decisions |
