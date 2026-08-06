import path from 'node:path';
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'sqlite',
  dbCredentials: {
    url: path.resolve(__dirname, '..', 'data', 'app.db'),
  },
});
