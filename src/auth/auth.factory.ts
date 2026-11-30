// Email + password sign-in.
// No admin plugin: roles are managed by our role and user_role tables.
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth } from 'better-auth';
import { createAuthMiddleware, isAPIError } from 'better-auth/api';
import type { Database } from '../db/db.module.js';
import * as schema from '../db/schema/index.js';
import { AuthRepository } from './auth.repository.js';

export const AUTH = Symbol('AUTH');

export type Auth = ReturnType<typeof createAuth>;

// Only HTTP sign-ups get the student role, and clients cannot choose another
// one. Accounts created on the server (auth.api, no request) get their roles
// from the calling code, such as the seed.
export function grantStudentRoleOnSignUp(
  repository: Pick<AuthRepository, 'assignRole'>,
) {
  return async (
    user: { id: string },
    context: { request?: Request } | null,
  ): Promise<void> => {
    if (context?.request) {
      await repository.assignRole(user.id, 'STUDENT');
    }
  };
}

// Better Auth requires `name`: it is rebuilt from the first and last names so
// that the three fields always agree, whatever the client sent. Better Auth
// has already checked that firstName and lastName are strings.
export function buildFullName<T extends Record<string, unknown>>(
  user: T,
): T & { firstName: string; lastName: string; name: string } {
  const firstName = String(user.firstName).trim();
  const lastName = String(user.lastName).trim();
  return { ...user, firstName, lastName, name: `${firstName} ${lastName}` };
}

// After a successful change-password, the temporary password is gone: the
// user no longer has to replace it.
export function clearMustUpdatePasswordAfterChange(
  repository: Pick<AuthRepository, 'clearMustUpdatePassword'>,
) {
  return async (path: string, returned: unknown): Promise<void> => {
    if (
      path === '/change-password' &&
      returned !== null &&
      typeof returned === 'object' &&
      !isAPIError(returned) &&
      'user' in returned
    ) {
      const { user } = returned as { user: { id: string } };
      await repository.clearMustUpdatePassword(user.id);
    }
  };
}

// A function rather than a constant so that each caller passes its own Drizzle
// client: the DbModule's client in the application, the seed's client in the
// seed. BETTER_AUTH_SECRET and BETTER_AUTH_URL are read from the environment.
export function createAuth(db: Database) {
  const repository = new AuthRepository(db);
  const clearMustUpdatePassword =
    clearMustUpdatePasswordAfterChange(repository);

  return betterAuth({
    database: drizzleAdapter(db, { provider: 'pg', schema }),
    emailAndPassword: { enabled: true },
    // same origins as the CORS setup in configure-app.ts
    trustedOrigins: process.env.CORS_ORIGIN?.split(',') ?? [],
    user: {
      additionalFields: {
        firstName: { type: 'string', required: true },
        lastName: { type: 'string', required: true },
        // set by the server only (account created by an admin)
        mustUpdatePassword: {
          type: 'boolean',
          required: false,
          defaultValue: false,
          input: false,
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => ({ data: buildFullName(user) }),
          after: grantStudentRoleOnSignUp(repository),
        },
      },
    },
    hooks: {
      after: createAuthMiddleware(async (ctx) => {
        await clearMustUpdatePassword(ctx.path, ctx.context.returned);
      }),
    },
  });
}
