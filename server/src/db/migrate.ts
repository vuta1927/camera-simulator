import path from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { db } from './client';

const log = logger.child('[db]');

/** Runs pending migrations from `server/drizzle/` — idempotent, safe to call on every boot. */
export function runMigrations(): void {
  const migrationsFolder = path.join(env.repoRoot, 'server', 'drizzle');
  migrate(db, { migrationsFolder });
  log.info('migrations up to date');
}
