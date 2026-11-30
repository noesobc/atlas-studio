# Getting started from scratch

How to run Atlas Studio on a new machine: SQL Server, then the API, then the frontend. It takes about 15 minutes, most of it installing SQL Server.

## 1. Requirements

| Tool | Version | Notes |
| --- | --- | --- |
| Node.js | 24 | Comes with npm; the repository pins `npm@12` (`packageManager`) |
| SQL Server | 2019 or later | Express (free) is enough. On macOS or Linux, use the Docker image (step 2b) |
| Git | any | |

Optional: SQL Server Management Studio (SSMS) or `sqlcmd` to run the SQL below.

## 2a. SQL Server on Windows (Express)

1. **Install SQL Server Express** with the default instance name (`SQLEXPRESS`).
2. **Allow SQL logins.** In SSMS: right-click the server → *Properties* → *Security* → *SQL Server and Windows Authentication mode*. Restart the service.
3. **Enable TCP on port 1433.** Express listens on a dynamic port by default, and Prisma connects over TCP:
   - open *SQL Server Configuration Manager* → *SQL Server Network Configuration* → *Protocols for SQLEXPRESS*;
   - enable *TCP/IP*; in its *IP Addresses* tab, under *IPAll*, clear *TCP Dynamic Ports* and set *TCP Port* to `1433`;
   - restart the *SQL Server (SQLEXPRESS)* service.
4. **Create the login the API uses.** Connect as an administrator (Windows authentication) and run, with a password of your own:

   ```sql
   CREATE LOGIN atlas_app WITH PASSWORD = 'choose-a-strong-password';
   -- Lets Prisma create the databases (development, tests and its temporary shadow database).
   ALTER SERVER ROLE dbcreator ADD MEMBER atlas_app;
   ```

   The API's migrations create the `AtlasStudio` database in step 4 and the e2e runner creates `AtlasStudio_Test`; as their creator, `atlas_app` owns both.

   If the database already exists (created by an administrator), map the login into it instead:

   ```sql
   USE AtlasStudio;
   CREATE USER atlas_app FOR LOGIN atlas_app;
   ALTER ROLE db_owner ADD MEMBER atlas_app;
   ```

## 2b. SQL Server in Docker (any OS)

```bash
docker run -d --name atlas-sql -p 1433:1433 \
  -e ACCEPT_EULA=Y -e MSSQL_SA_PASSWORD='Choose-a-strong-password1' \
  mcr.microsoft.com/mssql/server:2022-latest
```

Then create the `atlas_app` login as in step 2a.4, connecting as `sa` (for example with SSMS, Azure Data Studio or `sqlcmd -S localhost -U sa`).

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

- `DATABASE_URL`: replace `CAMBIAR` with the password of `atlas_app`.
- `JWT_SECRET`: a random string of at least 32 characters. Generate one with
  `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.
- `PORT`, `CORS_ORIGIN` and `JWT_EXPIRES_IN` can keep their defaults.

Then:

```bash
npm run prisma:deploy   # creates the AtlasStudio database and its 12 tables
npm run start:dev       # http://localhost:3000/api, reloads on changes
```

Check it:

- http://localhost:3000/api/health answers `{"status":"ok","database":"up"}` (`503` with `"database":"down"` if SQL Server is unreachable);
- http://localhost:3000/api/docs opens Swagger, where every endpoint can be tried (sign in, copy `accessToken`, press **Authorize**).

The API refuses to start without `DATABASE_URL` or with a missing or placeholder `JWT_SECRET`, and says which one.

## 5. Start the frontend

In another terminal:

```bash
cd frontend
npm start               # http://localhost:4200
```

- Create an account on the registration screen: it is stored in SQL Server through the API.
- Or sign in with the local demo account, `demo@atlas.studio` / `atlas-demo`. It only exists in development builds, keeps its sample trips in the browser (IndexedDB) and works without the API.

## 6. Run the tests

| Where | Command | Needs |
| --- | --- | --- |
| `frontend/` | `npm test` | Nothing (fake IndexedDB and a mocked HTTP backend) |
| `frontend/` | `npm run check:prod-bundle` | Nothing: production build, then checks it has no demo or local storage |
| `backend/` | `npm run test:e2e` | SQL Server. Uses `AtlasStudio_Test` (created and migrated automatically) and refuses any database whose name does not end in `_Test` |

## 7. Production build

- `cd frontend && npm run build`: the app has no demo account and no local storage, and calls the API at `/api` on its own origin, so serve both behind the same host (for example a reverse proxy that forwards `/api` to the API).
- `cd backend && npm run build && npm start`: set the same variables as in `.env` in the server's environment, and run `npm run prisma:deploy` before each release that adds migrations. In particular:
  - `NODE_ENV=production`, which turns Swagger off;
  - `CORS_ORIGIN` set to the app's origin;
  - `TRUST_PROXY` set to the proxies in front (usually `1`), so the sign-in rate limit counts each client's IP and not the proxy's.

  See [security.md](security.md).

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `Login failed for user 'atlas_app'` | Mixed authentication is off (step 2a.2), or the password in `DATABASE_URL` is wrong |
| `Could not connect` / timeout on `localhost:1433` | TCP is disabled or on a dynamic port (step 2a.3), or the service was not restarted |
| `CREATE DATABASE permission denied` | `atlas_app` lacks `dbcreator` (step 2a.4) |
| `prisma migrate dev` reports drift and offers a reset | Usually `sysdiagrams`, created by SSMS's *Database Diagrams*. Do not accept: see "Getting started" in [backend/README.md](../backend/README.md) |
| Signing in says "Too many attempts. Wait a minute and try again." | More than 5 attempts in a minute from your address (`429 tooManyAttempts`). Wait, or restart the API: the counters are in memory |
| Signing in or registering says "Something went wrong. Try again." | The API is not running on port 3000, or `CORS_ORIGIN` does not include `http://localhost:4200` |
