import './src/env';
import { defineConfig, env } from 'prisma/config';

// Versions are pinned on purpose: no "update available" banner in every build.
process.env.PRISMA_HIDE_UPDATE_MESSAGE ??= 'true';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: env('DATABASE_URL') },
});
