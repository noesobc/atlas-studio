# Security

What the API does to protect accounts, how to configure it, and the limitations we know about.

## In place

### Authentication

- **Tokens.**
  - Access tokens are JWT signed with HS256 using `JWT_SECRET`, which must be at least 32 characters; without it the API does not start.
  - A global guard requires a token on every route except registration, sign-in and health.
- **Passwords.**
  - Hashed with PBKDF2-HMAC-SHA256: 600,000 iterations, a random 16-byte salt, compared in constant time.
  - A wrong password and an unknown email get the same error in the same time.
- **Ending sessions.** Changing the password invalidates older tokens. Tokens of deactivated or deleted accounts are refused.

Details: [backend/README.md](../backend/README.md#authentication).

### Rate limit on sign-in and registration

- **What is limited.** `POST /api/auth/login` and `POST /api/auth/register` allow `AUTH_RATE_LIMIT` attempts (default 5) per client IP every `AUTH_RATE_WINDOW` seconds (default 60). It uses `@nestjs/throttler` (`backend/src/auth/auth-throttler.guard.ts`).
- **How attempts are counted.**
  - Every attempt counts, successful, wrong or invalid. The limit is checked before the body and the password.
  - Sign-in and registration count separately. No other route is limited.
- **Past the limit.**
  - The API answers `429` with the usual error shape: `{ "statusCode": 429, "code": "tooManyAttempts", "message": "…" }`.
  - `Retry-After` gives the seconds left, and every limited response carries `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset`.
  - The frontend shows `auth.errors.tooManyAttempts`: "Too many attempts. Wait a minute and try again."
- **Behind a reverse proxy.** Set `TRUST_PROXY` so the API takes the client's IP from `X-Forwarded-For`; otherwise every client shares the proxy's address and one person can block everyone.
  - Use `1` for one proxy in front, or name the proxies (`loopback`, `10.0.0.1`).
  - Never use `true` when clients can reach the API directly: they could then send any `X-Forwarded-For` and skip the limit.
- **Limits of the counters.** They live in memory, so they are per API process and reset on restart. Several API instances would need a shared store, such as Redis with `@nestjs/throttler`'s storage option.

### HTTP security headers

- **Helmet** (`backend/src/app.setup.ts`) sends its headers on every response:
  - `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options`, `Referrer-Policy` and the `Cross-Origin-*` policies;
  - it also removes `X-Powered-By`.
- **Referrer-Policy.**
  - The API and Swagger use `no-referrer`.
  - The app's pages use `strict-origin-when-cross-origin`. Stadia Maps authenticates web pages by their domain, read from the `Referer`, and refuses tiles and searches without it. Other sites only receive the app's origin (`https://<service>.onrender.com/`), never its paths (trip ids) or query strings.
  - Leaflet sets the same policy on the map tiles, and the place search on its requests.
- **Content Security Policy.**
  - API responses are JSON only, so their policy allows nothing to load or frame them: `default-src 'none'; frame-ancestors 'none'`.
  - Swagger UI (development only) gets Helmet's default policy, which lets it load its own scripts, styles and images.
  - **The app's pages.** In production the API also serves the built frontend (`backend/src/web-app.ts`, see [deployment.md](deployment.md)). Those pages get a policy for exactly what the app loads:
    - scripts: its own files, plus the index page's inline stylesheet loader, allowed by its SHA-256 hash, computed when the API starts (no `'unsafe-inline'` for scripts);
    - styles: its own and inline ones (Angular adds component styles in `<style>` elements);
    - fonts: Google Fonts;
    - images: data URLs, blobs and Stadia Maps tiles (`tiles.stadiamaps.com`);
    - connections: the API, Stadia's API (`api.stadiamaps.com`, place search) and its tile host (a failed tile is fetched again to read why: quota or domain);
    - `frame-ancestors 'none'`.

### Swagger only in development

`/api/docs` and `/api/docs-json` are not served when `NODE_ENV=production`, so production does not publish the API's full description.

### Input and data access

- **Bodies.** Validated against their DTOs; unknown fields are rejected, and JSON bodies are capped at 5 MB.
- **CORS.** Limited to `CORS_ORIGIN`.
- **Ownership.**
  - Each user only reaches their own trips; anything else answers `404`.
  - Ids are unique across users, and bookings can only point inside their own trip.

### Secrets

- Secrets live only in `backend/.env`, which git ignores.
- `backend/.env.example` lists every variable with placeholders.
- The e2e tests use their own JWT secret and their own database: the Neon `test` branch. They refuse to run against the `dev` database.
- The Neon connection strings carry the database password: they only go in `backend/.env` (or the server's environment), with `sslmode=verify-full`.
- The website needs no map key: Stadia Maps authenticates it by domain. The native app's key (`STADIA_API_KEY`) comes from the build machine's environment (a Render variable or a GitHub Actions secret), never from a committed file, and the build script never prints it. A key shipped in an app can be extracted from it, so it gets its own key that can be revoked alone. See [deployment.md](deployment.md), "Maps and place search".

## Known limitation: the token in `localStorage`

The frontend keeps the access token in `localStorage` (`TokenStore`, `frontend/src/app/core/api/api.ts`), and `apiInterceptor` sends it as `Authorization: Bearer`.

**Risk.** Any script running on the app's origin can read `localStorage`. An XSS flaw, or a compromised dependency, could steal the token and use it from anywhere until it expires (`JWT_EXPIRES_IN`, 7 days by default) or the password is changed.

**What lowers the risk today:**

- Angular escapes and sanitizes what templates render.
- The token is only sent to the API's URL.
- Changing the password ends every other session.

### Moving to httpOnly cookies

An `HttpOnly` cookie cannot be read by scripts, so an XSS flaw could still act inside the page but could not take the token away.

#### Backend

1. **Set the token in a cookie.** Register, sign-in and password change set the token with `Set-Cookie`:
   - `atlas_session=<jwt>; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=<lifetime>`;
   - they stop returning `accessToken` in the body, or keep it only outside production for Swagger.
2. **Read the token from the cookie.** `JwtAuthGuard` reads it from the cookie (with `cookie-parser`) instead of the `Authorization` header.
3. **Add `POST /api/auth/logout`**, which clears the cookie. JWTs are stateless, so a stolen copy stays valid until it expires. To revoke sessions on logout, keep a per-user session version or a session table and check it in the guard, as `passwordChangedAt` already does.
4. **Protect against CSRF**, since the browser now sends credentials by itself:
   - `SameSite=Strict` and serving the app and `/api` from the same origin (as production already does) cover most of it;
   - add a check of `Origin`, or a double-submit CSRF token, on every request that changes data.
5. **Development.** The app (`:4200`) and the API (`:3000`) are different origins. Either:
   - proxy `/api` through `ng serve` (`proxy.conf.json`, recommended, so development matches production); or
   - enable `credentials: true` in CORS.
6. **Swagger.** Describe the cookie with `addCookieAuth`, or keep bearer tokens in development only.

#### Frontend

1. **Remove the token from `localStorage`.** `TokenStore` goes away, and `apiInterceptor` stops adding `Authorization`; it only adds `withCredentials: true` if the API stays on another origin.
2. **Restore the session.** Keep calling `GET /api/auth/me` on start: the cookie answers for the user. The kind of session (`atlas.session.storage`) can stay in `localStorage`, since it holds no secret.
3. **Sign out.** Signing out calls `POST /api/auth/logout`. The `401 notSignedIn` handling stays as it is.
4. **Password change.** Nothing to store: the server sets the new cookie.

#### Tests

- **e2e:** read and send the cookie instead of the header, and check its flags (`HttpOnly`, `Secure`, `SameSite`) and the CSRF check.
- **Frontend:** update `data/api.spec.ts`, since there is no token in storage any more.

**Until then.** The app is served with the strict Content-Security-Policy above, which leaves an injected script no way to run. Also keep `JWT_EXPIRES_IN` short in production, for example `12h`.
