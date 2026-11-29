# Atlas Studio

A visual travel planner: organize trips, compare itineraries and manage budgets.

| Folder | Contents |
| --- | --- |
| [`frontend/`](frontend/) | Angular 22 app (see [frontend/README.md](frontend/README.md)) |
| [`backend/`](backend/) | API: NestJS + Prisma + SQL Server (see [backend/README.md](backend/README.md)) |
| [`packages/domain/`](packages/domain/) | `@atlas/domain`: entities and business rules shared by both |

The repository is an npm workspace: install everything once from the root.

```bash
npm install                        # in the repository root
cd frontend && npm start           # http://localhost:4200
cd backend && npm run start:dev    # http://localhost:3000/api (needs backend/.env)
```
