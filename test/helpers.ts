import type { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuthRepository } from './../src/auth/auth.repository.js';
import type { RoleLabel } from './../src/common/roles.js';
import type { Database } from './../src/db/db.module.js';
import { DRIZZLE } from './../src/db/db.module.js';
import { role, user } from './../src/db/schema/index.js';

export const PASSWORD = 'Password1234!';

// CI only runs the migrations, not the seed.
export async function insertRoles(db: Database) {
  await db
    .insert(role)
    .values([{ label: 'ADMIN' }, { label: 'TEACHER' }, { label: 'STUDENT' }])
    .onConflictDoNothing();
}

// Signs up through the API (student role), then grants the requested role.
// Returns the user id and the session cookie.
export async function signUpAs(
  app: INestApplication<App>,
  email: string,
  label: RoleLabel,
) {
  const response = await request(app.getHttpServer())
    .post('/api/auth/sign-up/email')
    .send({
      name: 'Test',
      firstName: 'Test',
      lastName: label,
      email,
      password: PASSWORD,
    })
    .expect(200);
  const db = app.get<Database>(DRIZZLE);
  const [created] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email));
  if (label !== 'STUDENT') {
    await app.get(AuthRepository).assignRole(created.id, label);
  }
  return { id: created.id, cookie: response.get('Set-Cookie')! };
}
