import { resolve } from 'node:path';

/** Where `npm run build -w @atlas/frontend` leaves the app, from backend/dist. */
const BUILT_WEB_APP = resolve(__dirname, '..', '..', 'frontend', 'dist', 'atlas-studio', 'browser');

/** Settings read from the environment (backend/.env). The API refuses to start without the required ones. */
export interface AppConfig {
  databaseUrl: string;
  port: number;
  corsOrigins: string[];
  jwtSecret: string;
  /** Token lifetime: seconds, or a number with a unit (`15m`, `12h`, `7d`). */
  jwtExpiresIn: string;
  /** `NODE_ENV=production`: no Swagger. */
  production: boolean;
  /** Attempts allowed per client IP on sign-in and on registration (each counted apart) within `authRateWindowSeconds`. */
  authRateLimit: number;
  authRateWindowSeconds: number;
  /** Express "trust proxy": which proxies may set X-Forwarded-For, so the rate limit sees the client's IP. Off by default. */
  trustProxy: boolean | number | string;
  /**
   * Folder of the built frontend, served on the same origin: /api is the API,
   * any other path a file of the app or its index.html. WEB_APP_DIR, or the
   * frontend's build output in production; null serves no app (development
   * runs the frontend with ng serve).
   */
  webAppDir: string | null;
}

const DURATION = /^\d+(ms|s|m|h|d|w|y)?$/;

function positiveInteger(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} "${raw}" must be a whole number of at least 1.`);
  return value;
}

/** `1`, `2`… hops; `true`/`false`; or addresses and names Express understands (`loopback`, `10.0.0.1`). */
function trustProxy(raw: string | undefined): boolean | number | string {
  if (raw === undefined || raw === '' || raw === 'false') return false;
  if (raw === 'true') return true;
  return /^\d+$/.test(raw) ? Number(raw) : raw;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set (see backend/.env.example).');
  if (!/^postgres(ql)?:\/\//.test(databaseUrl)) throw new Error('DATABASE_URL must be a PostgreSQL connection string (postgresql://…, see backend/.env.example).');

  const jwtSecret = env.JWT_SECRET ?? '';
  if (jwtSecret.length < 32 || jwtSecret.includes('CHANGE_ME')) {
    throw new Error('JWT_SECRET must be a random string of at least 32 characters (see backend/.env.example).');
  }

  const jwtExpiresIn = env.JWT_EXPIRES_IN ?? '7d';
  if (!DURATION.test(jwtExpiresIn)) throw new Error(`JWT_EXPIRES_IN "${jwtExpiresIn}" is not a duration like 3600, 15m, 12h or 7d.`);

  return {
    databaseUrl,
    port: Number(env.PORT ?? 3000),
    corsOrigins: (env.CORS_ORIGIN ?? 'http://localhost:4200').split(',').map((o) => o.trim()),
    jwtSecret,
    jwtExpiresIn,
    production: env.NODE_ENV === 'production',
    authRateLimit: positiveInteger(env, 'AUTH_RATE_LIMIT', 5),
    authRateWindowSeconds: positiveInteger(env, 'AUTH_RATE_WINDOW', 60),
    trustProxy: trustProxy(env.TRUST_PROXY),
    webAppDir: env.WEB_APP_DIR ? resolve(env.WEB_APP_DIR) : env.NODE_ENV === 'production' ? BUILT_WEB_APP : null,
  };
}
