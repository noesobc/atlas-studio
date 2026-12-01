# Atlas Studio

A visual travel planner: organize trips, compare itineraries and manage budgets.

| Folder | Contents |
| --- | --- |
| [`frontend/`](frontend/) | Angular 22 app (see [frontend/README.md](frontend/README.md)) |
| [`backend/`](backend/) | API: NestJS + Prisma + PostgreSQL on Neon (see [backend/README.md](backend/README.md)) |
| [`packages/domain/`](packages/domain/) | `@atlas/domain`: entities and business rules shared by both |
| [`docs/`](docs/) | Setup guide, security notes and diagrams |

## Quick start

Needs Node.js 24 and a Neon project (PostgreSQL) with a `dev` and a `test` branch. **Setting it all up on a new machine, Neon included: [docs/getting-started.md](docs/getting-started.md).**

The repository is an npm workspace: install everything once from the root.

```bash
npm install                        # in the repository root

cd backend
cp .env.example .env               # paste the Neon connection strings and set a JWT_SECRET
npm run prisma:deploy              # creates the tables in the dev branch
npm run start:dev                  # http://localhost:3000/api (Swagger at /api/docs, development only)

cd ../frontend
npm start                          # http://localhost:4200
```

In development, `demo@atlas.studio` / `atlas-demo` signs in to a local demo account with sample trips that works without the API. Every other account is stored in PostgreSQL through the API.

## Tests

```bash
cd frontend && npm test            # unit tests (Vitest)
cd backend && npm run test:e2e     # end-to-end tests against the Neon test branch
```

## Documentation

| Document | Contents |
| --- | --- |
| [docs/getting-started.md](docs/getting-started.md) | Setup from scratch: Neon, API, frontend, tests, production build, troubleshooting |
| [backend/README.md](backend/README.md) | Configuration, authentication, errors, endpoints, booking rules, database, e2e tests |
| [frontend/README.md](frontend/README.md) | Accounts, data layer, architecture, internationalization |
| [docs/deployment.md](docs/deployment.md) | Publishing on Render as one web service (Blueprint in `render.yaml`): variables, JWT secret, the free plan, the Capacitor origins later |
| [docs/security.md](docs/security.md) | Security measures (rate limit, Helmet, Swagger only in development), known limitations and the plan for httpOnly cookies |
| [docs/diagrams/er.md](docs/diagrams/er.md) | Entity-relationship diagram of the database and its design decisions |
