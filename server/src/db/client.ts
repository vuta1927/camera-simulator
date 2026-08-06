import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import * as schema from './schema';

const log = logger.child('[db]');

/** Ensures the data directory (and uploads subdirectory) exist before opening the DB file. */
export function ensureDataDirs(): void {
  fs.mkdirSync(env.dataDir, { recursive: true });
  fs.mkdirSync(env.uploadsDir, { recursive: true });
}

ensureDataDirs();

const sqlite = new Database(env.dbPath);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');

log.info(`opened ${path.relative(env.repoRoot, env.dbPath)}`);

export const db = drizzle(sqlite, { schema });
export { sqlite };
