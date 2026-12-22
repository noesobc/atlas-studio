# Getting started from scratch

How to run Atlas Studio on a new machine: the database on Neon, then the API, then the frontend. It takes about 10 minutes.

## 1. Requirements

| Tool | Version | Notes |
| --- | --- | --- |
| Node.js | 24 | Comes with npm; the repository pins `npm@12` (`packageManager`) |
| A Neon account | free plan | PostgreSQL in the cloud: [neon.tech](https://neon.tech) |
| Git | any | |

Nothing to install for the database: the API connects to Neon over the internet (TLS on port 5432).

## 2. The database on Neon

Everything here is done in the Neon console.

1. **Create a project**, PostgreSQL 17, in the region closest to you. It comes with a default branch and a database (`neondb`, or another name you choose).
2. **Create two branches** from the default branch (*Branches* → *New branch*):
   - **`dev`**: the API's database in development;
   - **`test`**: the e2e tests' database. The tests empty it on every run, so keep nothing there.

   Each branch is a full copy of the database with its own compute and its own connection strings.
3. **Copy the connection strings** of each branch: open the branch, press *Connect*, and copy the string twice:
   - with **Connection pooling** on (the host ends in `-pooler`): the app uses it;
   - with it off (the same host without `-pooler`): migrations use it, because they need a session of their own, which the pooler does not guarantee.

You will paste them into `backend/.env` in step 4. They contain the password: never commit or share them.

## 3. Install the dependencies

From the repository root, once (npm workspaces: `frontend`, `backend`, `packages/domain`):

```bash
git clone https://github.com/noesobc/atlas-studio.git
cd atlas-studio
npm install
```

## 4. Configure and start the API

```bash
cd backend
cp .env.example .env
```

Edit `backend/.env` (it is ignored by git; never commit it):

- `DATABASE_URL` / `DIRECT_URL`: the `dev` branch, pooled and direct (step 2.3).
- `TEST_DATABASE_URL` / `TEST_DIRECT_URL`: the `test` branch, pooled and direct.
- In all four, write `sslmode=verify-full` where Neon shows `sslmode=require`. node-postgres already treats `require` as `verify-full`, but it prints a security warning for it.
- `JWT_SECRET`: a random string of at least 32 characters. Generate one with
  `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.
- `PORT`, `CORS_ORIGIN` and `JWT_EXPIRES_IN` can keep their defaults.

Then:

```bash
npm run prisma:deploy   # creates the 14 tables in the dev branch (through DIRECT_URL)
npm run start:dev       # http://localhost:3000/api, reloads on changes
```

Check it:

- http://localhost:3000/api/health answers `{"status":"ok","database":"up"}` (`503` with `"database":"down"` if Neon is unreachable);
- http://localhost:3000/api/docs opens Swagger, where every endpoint can be tried (sign in, copy `accessToken`, press **Authorize**).

The API refuses to start without a PostgreSQL `DATABASE_URL` or with a missing or placeholder `JWT_SECRET`, and says which one. A compute that has been idle for a while takes a moment to wake up on the first query.

## 5. Start the frontend

In another terminal:

```bash
cd frontend
npm start               # http://localhost:4200
```

- Create an account on the registration screen: it is stored in PostgreSQL (the `dev` branch) through the API.
- Or sign in with the local demo account, `demo@atlas.studio` / `atlas-demo`. It only exists in development builds, keeps its sample trips in the browser (IndexedDB) and works without the API.
- Maps and place search come from Stadia Maps, which accepts `localhost` with no key or setup. The deployed site needs its domain authorized in Stadia (see [deployment.md](deployment.md), "Maps and place search").

## 6. Run the tests

| Where | Command | Needs |
| --- | --- | --- |
| `frontend/` | `npm test` | Nothing (fake IndexedDB and a mocked HTTP backend) |
| `frontend/` | `npm run check:prod-bundle` | Nothing: production build, then checks it has no demo or local storage |
| `frontend/` | `npx playwright install chromium` (once) | Only for browser checks of the running app with Playwright and axe (frontend/README.md, "Getting started"); the Chromium is a separate download, not an installed browser |
| `backend/` | `npm run test:e2e` | The `test` branch (`TEST_DATABASE_URL`, `TEST_DIRECT_URL`). It migrates and empties it. It refuses to run when those variables are missing, when they point at two different databases, or when it would be the `dev` database |

## 7. Production build

In production the API also serves the built app on the same origin: `/api` is the API, any other path the app. The app calls `/api` on its own origin, so it needs no CORS. From the repository root:

```bash
npm ci --include=dev && npm run build:prod   # domain, frontend (checked for demo data), API and Prisma client
npm run start:prod                           # pending migrations through DIRECT_URL, then the API with the app
```

Set the variables in the server's environment, not in a committed file:
- `NODE_ENV=production`, which turns Swagger off and serves the built app;
- `DATABASE_URL` and `DIRECT_URL` for a Neon branch of its own;
- a new `JWT_SECRET`;
- `TRUST_PROXY` set to the proxies in front (usually `1`), so the sign-in rate limit counts each client's IP and not the proxy's.

Publishing on Render, with the Blueprint in `render.yaml`: [deployment.md](deployment.md). See also [security.md](security.md).

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `DATABASE_URL must be a PostgreSQL connection string` | `backend/.env` still has an old value: copy the strings from Neon (step 2.3) |
| `password authentication failed` | The password in the string is wrong or was reset in Neon: copy the string again |
| `DIRECT_URL must be the direct connection string` | `DIRECT_URL` (or `TEST_DIRECT_URL`) has `-pooler` in the host: copy it with pooling off |
| `The datasource.url property is required` when migrating | `DIRECT_URL` is not set in `backend/.env` |
| `SECURITY WARNING: The SSL modes 'prefer', 'require'…` | The string says `sslmode=require`: change it to `sslmode=verify-full` |
| `Refusing to run the e2e tests: …` | The message says what is wrong: the `TEST_*` strings are missing, point at two different databases, or point at the `dev` database |
| The first request after a pause is slow | Neon suspends an idle compute and wakes it up on the next query |
| Signing in says "Too many attempts. Wait a minute and try again." | More than 5 attempts in a minute from your address (`429 tooManyAttempts`). Wait, or restart the API: the counters are in memory |
| A map says "Map not enabled for this site" or "The map can't load right now" | Stadia Maps refused the tiles: the site's domain is not authorized in the Stadia dashboard, or the monthly quota is spent (see [deployment.md](deployment.md), "Maps and place search") |
| Signing in or registering says "Something went wrong. Try again." | The API is not running on port 3000, or `CORS_ORIGIN` does not include `http://localhost:4200` |
