/** Settings read from the environment (backend/.env). The API refuses to start without the required ones. */
export interface AppConfig {
  databaseUrl: string;
  port: number;
  corsOrigins: string[];
  jwtSecret: string;
  /** Token lifetime: seconds, or a number with a unit (`15m`, `12h`, `7d`). */
  jwtExpiresIn: string;
}

const DURATION = /^\d+(ms|s|m|h|d|w|y)?$/;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set (see backend/.env.example).');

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
  };
}
