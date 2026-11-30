// Instance read by the Better Auth CLI (`npx auth@latest generate`), which looks
// for an `auth` export in src/auth/auth.ts. The application must not import this
// file: it would run before ConfigModule has loaded .env. Use auth.factory.ts.
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../db/schema/index.js';
import { createAuth } from './auth.factory.js';

export const auth = createAuth(drizzle(process.env.DATABASE_URL!, { schema }));
