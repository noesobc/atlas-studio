# Deploying to Render

Atlas Studio runs on [Render](https://render.com) as **one web service**. The NestJS API also serves the built Angular app on the same origin:

- `/api/…` is the API;
- any other path is a file of the app or its `index.html`, so reloading `/trips/…/studio` opens the app on that route;
- the production frontend calls `/api` on its own origin, so it needs no CORS.

The data lives in PostgreSQL on Neon (see [getting-started.md](getting-started.md)). The service is described in [`render.yaml`](../render.yaml), a Render Blueprint.

## What the Blueprint sets up

| Setting | Value |
| --- | --- |
| Service | `atlas-studio`, web, Node |
| Region | Frankfurt (`frankfurt`) |
| Plan | Free (`free`) |
| Branch | `main`, with a new deploy for every push (`autoDeployTrigger: commit`) |
| Build | `npm ci --include=dev && npm run build:prod` |
| Start | `npm run start:prod` |
| Health check | `/api/health` (200 when the API is up and reaches the database) |

- **Build:** `build:prod`, in the root `package.json`, runs these steps in order:
  1. builds `@atlas/domain`;
  2. builds the frontend for production, and fails if the bundle contains the demo account or local storage (`check:prod-bundle`);
  3. builds the API, which also generates the Prisma client.
- **`--include=dev`:** with `NODE_ENV=production` set, `npm ci` would leave out the dev dependencies (the Angular, Nest and Prisma CLIs) that the build needs.
- **Start:** `start:prod` applies any pending migrations (`prisma migrate deploy`, through `DIRECT_URL`), then starts the API (`node dist/main.js`) on the port Render gives it.
  - The free plan has no pre-deploy command, so this runs on every start. With nothing pending it takes a second.

## Create the service

1. **Neon: a branch for production.** In the Neon console, use the default branch, or create one (for example `production`). Do not reuse `dev` or `test`: the e2e tests empty `test`, and `dev` holds test data.
2. **Render: New → Blueprint.** Connect the GitHub repository `noesobc/atlas-studio` and choose the `main` branch. Render reads `render.yaml` and shows the `atlas-studio` service.
3. **Fill in the three secret variables** that Render asks for (they are marked `sync: false`, so they are never in the repository). See the next section.
4. **Apply.** Render runs the build (a few minutes the first time), then the start command. The start command creates the tables in the production branch with the migrations.
5. **Check it:**
   - `https://<service>.onrender.com/api/health` answers `{"status":"ok","database":"up"}`;
   - the app opens at `https://<service>.onrender.com/`;
   - `/api/docs` answers 404: Swagger is off in production.

From then on, every push to `main` deploys again, and a deploy whose health check fails keeps the previous version running.

## Variables

| Variable | Value | Where it comes from |
| --- | --- | --- |
| `NODE_ENV` | `production` (in the Blueprint) | Turns Swagger off, and serves the built frontend |
| `TRUST_PROXY` | `1` (in the Blueprint) | Render's proxy sets `X-Forwarded-For`, so the sign-in rate limit counts each client's address |
| `NODE_VERSION` | `24.15.0` (in the Blueprint) | The Node.js version the project is built and tested with |
| `DATABASE_URL` | **to fill in** | Neon console → the production branch → *Connect*, **with** connection pooling (the host ends in `-pooler`). Change `sslmode=require` to `sslmode=verify-full` |
| `DIRECT_URL` | **to fill in** | The same branch → *Connect*, **without** connection pooling (no `-pooler`). Same `sslmode=verify-full`. Used only for the migrations |
| `JWT_SECRET` | **to fill in** | A new random string, see below |
| `CORS_ORIGIN` | not set | Only needed for clients on another origin (see "Later: the Capacitor app") |

The variables can be changed later in Render under the service → *Environment*; Render offers to deploy again when you save them.

### A new JWT_SECRET for production

Never reuse the development secret: anyone who has it could sign valid tokens. Generate a new one with at least 32 random characters (this gives 64):

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Paste it into `JWT_SECRET` in Render, and keep no other copy. Changing it later signs everyone out: their tokens stop being valid.

## The free plan

- **It sleeps.** After 15 minutes without requests the service spins down. The next request wakes it up, which takes about a minute: the first page load after a pause is slow, then everything is fast again.
- **Hours.** Render gives 750 free instance hours per workspace each month. A sleeping service uses none, so one service is covered.
- **Restarts.** Render can restart a free service at any time, and its disk is not kept between deploys. Nothing is lost: the data is in Neon.
- **Resources.** 0.1 CPU and 512 MB of memory: enough for a personal planner, not for heavy use.
- **Neon sleeps too.** On Neon's free plan the database compute also suspends when idle, and wakes up on the first query in about a second.

## Running the production build locally

To try exactly what Render runs, with `NODE_ENV=production` and the Neon strings in the environment:

```bash
npm ci --include=dev && npm run build:prod
npm run start:prod              # applies migrations through DIRECT_URL, then serves on PORT (3000 by default)
```

Point `DATABASE_URL` and `DIRECT_URL` at the `dev` branch, not at production. `start:prod` applies pending migrations to whichever database `DIRECT_URL` names.

## Later: the Capacitor app

The native app built with Capacitor will load its files from inside the app, so its requests come from another origin and need CORS:

- **Origins.** Set `CORS_ORIGIN` in Render to the app's origins, comma-separated: usually `https://localhost` (Android) and `capacitor://localhost` (iOS), or whatever its Capacitor configuration sets. The web app itself needs no entry.
- **API URL.** The app's build must call the full API URL (`https://<service>.onrender.com/api`) instead of `/api`.
- **Sign-in.** The access token keeps working the same way: it is sent in the `Authorization` header, not as a cookie.
