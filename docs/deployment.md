# Deploying to Render

Atlas Studio runs on [Render](https://render.com) as **one web service**. The NestJS API also serves the built Angular app on the same origin:

- `/api/…` is the API;
- any other path is a file of the app or its `index.html`, so reloading `/trips/…/studio` opens the app on that route;
- the production frontend calls `/api` on its own origin, so it needs no CORS.

The data lives in PostgreSQL on Neon (see [getting-started.md](getting-started.md)), and the maps come from Stadia Maps (see "Maps and place search"; authorize the site's domain there before the first deploy). The service is described in [`render.yaml`](../render.yaml), a Render Blueprint.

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
| `STADIA_API_KEY` | not set | Not needed by the website: Stadia Maps accepts it by its domain. Only for builds of the native app (see "Maps and place search") |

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

## Maps and place search (Stadia Maps)

Every map (Trip Studio, the calendar, Home and the trip cards) loads raster tiles from [Stadia Maps](https://stadiamaps.com/), in the **Alidade Smooth** style: muted colours and quiet labels that suit the app. Place search uses Stadia's [autocomplete API](https://docs.stadiamaps.com/geocoding-search-autocomplete/search-autocomplete/). Both live in `frontend/src/app/map/map-provider.ts`.

### Authorizing the website (no key)

On the web, Stadia authenticates by **domain**, so the browser never needs a key.

1. Create a Stadia Maps account and, in its dashboard, a property for Atlas Studio.
2. Under the property's authentication, add the site's domain: `<service>.onrender.com`, and any custom domain.
3. Nothing else: requests from that domain are accepted.

- **Development:** `localhost` works without any setup.
- **Referer:** Stadia reads the domain from the `Referer`. The pages send `Referrer-Policy: strict-origin-when-cross-origin`, and the tiles and searches set the same policy, so they carry the app's origin (never its paths). Under `no-referrer` Stadia would refuse them.

### What the app does

- **Attribution:** every map credits Stadia Maps, OpenMapTiles and OpenStreetMap, as Stadia requires. Full maps link each one; the small previews (trip cards, Home) show the three names on the map.
- **Tiles:** Leaflet only loads the tiles in view (up to zoom 20, @2x on sharp screens), and only once the map is framed on the trip, so no request is spent on a starting view nobody sees.
- **Searches:** the offline list of cities answers at once. Stadia is asked after a 450 ms pause, from 3 characters, with one request at a time (a new one cancels the one under way), and answers are cached per language and text for the session.
- **Refusals:**
  - If a tile fails, the map fetches it once more to read the status. With a spent quota (`429`), an unauthorized domain or key (`401`/`403`), or no connection, every map hides its tiles and shows a notice saying which. Pins and routes still show.
  - The place search shows the same reason under the offline cities. After `429` it pauses for five minutes; after `401`/`403` it stops for the session.
- **CSP:** `img-src` allows `tiles.stadiamaps.com`; `connect-src` allows `api.stadiamaps.com` (search) and `tiles.stadiamaps.com` (reading why a tile failed). See [security.md](security.md).
- **Quota:** check the property's usage in the Stadia dashboard; the plan sets how many requests are included each month.

### The API key (future Capacitor app)

Inside the native app, requests come from a WebView, not from the website. The origin is `https://localhost` on Android and `capacitor://localhost` on iOS, which identifies nobody, so domain authentication can't work there. The app authenticates with an **API key** instead.

- **How it gets in:** the frontend's `build`, `start` and `watch` scripts run the Angular CLI through `frontend/scripts/ng.mjs`. That script reads the `STADIA_API_KEY` environment variable and passes it as a build-time constant (`--define`). `map-provider.ts` then adds `api_key=…` to the tile and search URLs.
- **Unset (the default):** the constant is empty and no key is sent. That is how the website is built.
- **Never in the repository:** the key only comes from the environment of the machine that builds. It is not in `.env` files, `render.yaml` or any committed file, and the build script never prints it; it only says whether a key was used.
- **Use its own key:** create a separate key in the Stadia dashboard for the app, so it can be revoked on its own. A key shipped inside an app can be extracted from it, so keep an eye on its usage.

#### On Render

The website doesn't need the key: leave `STADIA_API_KEY` unset on the web service, and Stadia accepts it by its domain.

If a build on Render ever needs it (for example a separate service that builds the native bundle):

1. Open the service in the [Render dashboard](https://dashboard.render.com/) → **Environment**.
2. **Add environment variable:** key `STADIA_API_KEY`, the key as its value. **Save changes**.
3. Run a new deploy (**Manual Deploy → Deploy latest commit**). The build log shows "Stadia Maps: building with the API key from STADIA_API_KEY."

With the Blueprint, list it in `render.yaml` without a value (`- key: STADIA_API_KEY` with `sync: false`), so Render asks for it in the dashboard and it never reaches the repository.

#### On GitHub Actions

1. In the repository: **Settings → Secrets and variables → Actions → New repository secret**, named `STADIA_API_KEY`, with the key as its value.
2. In the workflow that builds the app for Capacitor, pass it to the frontend build as an environment variable:

```yaml
- name: Build the web bundle for Capacitor
  working-directory: frontend
  env:
    STADIA_API_KEY: ${{ secrets.STADIA_API_KEY }}
  run: npm run build
```

GitHub hides secrets in the logs. Don't echo the variable, and don't pass it to jobs that run for pull requests from forks.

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
- **Maps.** Build the app's bundle with `STADIA_API_KEY` set, since the WebView's origin can't be authorized by domain (see "Maps and place search").
