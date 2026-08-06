/**
 * Standalone `npm run db:migrate` entry point — runs migrations and exits.
 * Kept separate from `migrate.ts` (which only exports `runMigrations`) so
 * bundling `index.ts` never pulls in a self-invoking "am I the entry point"
 * check that would misfire once esbuild flattens everything into one file.
 */
import { sqlite } from './client';
import { runMigrations } from './migrate';

runMigrations();
sqlite.close();
