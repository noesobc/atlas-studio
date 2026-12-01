import './src/env';
import { defineConfig, env } from 'prisma/config';

// Versions are pinned on purpose: no "update available" banner in every build.
process.env.PRISMA_HIDE_UPDATE_MESSAGE ??= 'true';

/**
 * The Prisma CLI (migrate, studio) uses Neon's direct connection: migrations
 * need a session of their own, which the pooler (host with `-pooler`) does not
 * guarantee. The app itself uses the pooled DATABASE_URL.
 */
function directUrl(): string {
  const url = env('DIRECT_URL');
  if (/^[^@]*@[^/]*-pooler\./.test(url)) {
    throw new Error('DIRECT_URL must be the direct connection string: remove "-pooler" from the host (see backend/.env.example).');
  }
  return url;
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // `prisma generate` (and so the build) needs no database: without DIRECT_URL
  // only the commands that connect (migrate, studio) fail, and they say so.
  ...(process.env.DIRECT_URL ? { datasource: { url: directUrl() } } : {}),
});
