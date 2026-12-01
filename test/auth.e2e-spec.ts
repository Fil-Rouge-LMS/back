import { Controller, Get, INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq, inArray, like } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/configure-app.js';
import type { Auth } from './../src/auth/auth.factory.js';
import { AUTH } from './../src/auth/auth.factory.js';
import { AuthRepository } from './../src/auth/auth.repository.js';
import { RequireRoles } from './../src/common/decorators/require-roles.decorator.js';
import type { Database } from './../src/db/db.module.js';
import { DRIZZLE } from './../src/db/db.module.js';
import { role, user } from './../src/db/schema/index.js';

// Test-only routes: the application has no role-protected route yet.
// No guard is declared here: SessionGuard and RolesGuard are global.
@Controller('test-roles')
class RolesTestController {
  @Get('admin')
  @RequireRoles('ADMIN')
  admin() {
    return 'ok';
  }

  @Get('nobody')
  @RequireRoles()
  nobody() {
    return 'ok';
  }

  @Get('signed-in')
  signedIn() {
    return 'ok';
  }
}

@Module({ controllers: [RolesTestController] })
class RolesTestModule {}

const EMAIL_PREFIX = 'e2e-auth-';
const PASSWORD = 'Password1234!';
let counter = 0;
const nextEmail = () => `${EMAIL_PREFIX}${Date.now()}-${counter++}@example.com`;

describe('Authentication (e2e)', () => {
  let app: INestApplication<App>;
  let db: Database;
  let http: () => App;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule, RolesTestModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    http = () => app.getHttpServer();
    db = app.get<Database>(DRIZZLE);
    // CI only runs the migrations, not the seed
    await db
      .insert(role)
      .values([{ label: 'ADMIN' }, { label: 'TEACHER' }, { label: 'STUDENT' }])
      .onConflictDoNothing();
  });

  afterAll(async () => {
    await db.delete(user).where(like(user.email, `${EMAIL_PREFIX}%`));
    await app.close();
  });

  async function signUp(email = nextEmail(), extra: object = {}) {
    const response = await request(http())
      .post('/api/auth/sign-up/email')
      .send({
        name: 'Ada',
        firstName: 'Ada',
        lastName: 'Lovelace',
        email,
        password: PASSWORD,
        ...extra,
      })
      .expect(200);
    return { email, response, cookie: response.get('Set-Cookie')! };
  }

  it('sign-up opens a session and grants the student role only', async () => {
    const { email, cookie } = await signUp();

    const { body } = await request(http())
      .get('/api/users/me')
      .set('Cookie', cookie)
      .expect(200);

    expect(body.status).toBe('success');
    expect(body.data).toMatchObject({
      name: 'Ada Lovelace',
      firstName: 'Ada',
      lastName: 'Lovelace',
      email,
      roles: ['STUDENT'],
      mustUpdatePassword: false,
    });
  });

  it('sign-up ignores a role sent by the client', async () => {
    const { cookie } = await signUp(nextEmail(), {
      role: 'ADMIN',
      roles: ['ADMIN'],
    });

    const { body } = await request(http())
      .get('/api/users/me')
      .set('Cookie', cookie)
      .expect(200);

    expect(body.data.roles).toEqual(['STUDENT']);
  });

  it('sign-up requires the first and last names', async () => {
    await request(http())
      .post('/api/auth/sign-up/email')
      .send({ name: 'Ada', email: nextEmail(), password: PASSWORD })
      .expect(400);
  });

  it('sign-up ignores mustUpdatePassword sent by the client', async () => {
    const { cookie } = await signUp(nextEmail(), { mustUpdatePassword: true });

    const { body } = await request(http())
      .get('/api/users/me')
      .set('Cookie', cookie)
      .expect(200);

    expect(body.data.mustUpdatePassword).toBe(false);
  });

  it('a server-side sign-up grants no role', async () => {
    const auth = app.get<Auth>(AUTH);
    const { user: created } = await auth.api.signUpEmail({
      body: {
        name: 'Prof',
        firstName: 'Paul',
        lastName: 'Prof',
        email: nextEmail(),
        password: PASSWORD,
      },
    });

    await expect(
      app.get(AuthRepository).findRoleLabels(created.id),
    ).resolves.toEqual([]);
  });

  it('GET /api/users/me answers 401 in JSend without a session', async () => {
    const { body } = await request(http()).get('/api/users/me').expect(401);

    expect(body).toEqual({
      status: 'fail',
      data: { message: 'Vous devez être connecté.' },
    });
  });

  it('sign-in accepts the right password and refuses a wrong one', async () => {
    const { email } = await signUp();

    await request(http())
      .post('/api/auth/sign-in/email')
      .send({ email, password: 'WrongPassword1!' })
      .expect(401);

    const { headers } = await request(http())
      .post('/api/auth/sign-in/email')
      .send({ email, password: PASSWORD })
      .expect(200);
    expect(headers['set-cookie']).toBeDefined();
  });

  it('change-password replaces the password', async () => {
    const { email, cookie } = await signUp();
    const newPassword = 'NewPassword1234!';

    await request(http())
      .post('/api/auth/change-password')
      .set('Cookie', cookie)
      .send({ currentPassword: PASSWORD, newPassword })
      .expect(200);

    await request(http())
      .post('/api/auth/sign-in/email')
      .send({ email, password: PASSWORD })
      .expect(401);
    await request(http())
      .post('/api/auth/sign-in/email')
      .send({ email, password: newPassword })
      .expect(200);
  });

  it('sign-out ends the session', async () => {
    const { cookie } = await signUp();

    const session = await request(http())
      .get('/api/auth/get-session')
      .set('Cookie', cookie)
      .expect(200);
    expect(session.body.user).toBeDefined();

    await request(http())
      .post('/api/auth/sign-out')
      .set('Cookie', cookie)
      .expect(200);

    await request(http())
      .get('/api/users/me')
      .set('Cookie', cookie)
      .expect(401);
    const after = await request(http())
      .get('/api/auth/get-session')
      .set('Cookie', cookie)
      .expect(200);
    expect(after.body).toBeNull();
  });

  it('public routes answer without a session, with security headers', async () => {
    const { headers } = await request(http()).get('/api/health').expect(200);

    expect(headers['x-content-type-options']).toBe('nosniff');
  });

  describe('temporary password', () => {
    async function signUpWithTemporaryPassword() {
      const account = await signUp();
      await db
        .update(user)
        .set({ mustUpdatePassword: true })
        .where(eq(user.email, account.email));
      return account;
    }

    it('blocks the API except /users/me until the password is changed', async () => {
      const { cookie } = await signUpWithTemporaryPassword();

      const me = await request(http())
        .get('/api/users/me')
        .set('Cookie', cookie)
        .expect(200);
      expect(me.body.data.mustUpdatePassword).toBe(true);

      const blocked = await request(http())
        .get('/api/test-roles/signed-in')
        .set('Cookie', cookie)
        .expect(403);
      expect(blocked.body.data.code).toBe('PASSWORD_CHANGE_REQUIRED');

      await request(http())
        .post('/api/auth/change-password')
        .set('Cookie', cookie)
        .send({ currentPassword: PASSWORD, newPassword: 'NewPassword1234!' })
        .expect(200);

      await request(http())
        .get('/api/test-roles/signed-in')
        .set('Cookie', cookie)
        .expect(200);
    });

    it('keeps the flag when change-password is refused', async () => {
      const { email, cookie } = await signUpWithTemporaryPassword();

      await request(http())
        .post('/api/auth/change-password')
        .set('Cookie', cookie)
        .send({
          currentPassword: 'WrongPassword1!',
          newPassword: 'NewPassword1234!',
        })
        .expect(400);

      const [row] = await db
        .select({ flag: user.mustUpdatePassword })
        .from(user)
        .where(eq(user.email, email));
      expect(row.flag).toBe(true);
    });
  });

  it('routes are only served under /api', async () => {
    await request(http()).get('/health').expect(404);
    await request(http()).get('/users/me').expect(404);
    await request(http())
      .post('/auth/sign-in/email')
      .send({ email: nextEmail(), password: PASSWORD })
      .expect(404);
  });

  it.each([
    ['post', '/api/auth/delete-user'],
    ['post', '/api/auth/update-user'],
    ['post', '/api/auth/request-password-reset'],
    ['post', '/api/auth/sign-in/social'],
    ['get', '/api/auth/list-sessions'],
    ['get', '/api/auth/get-session/extra'],
  ] as const)('%s %s is not exposed', async (method, path) => {
    const { cookie } = await signUp();

    await request(http())[method](path).set('Cookie', cookie).expect(404);
  });

  describe('RequireRoles', () => {
    it('answers 401 without a session', async () => {
      await request(http()).get('/api/test-roles/admin').expect(401);
      await request(http()).get('/api/test-roles/signed-in').expect(401);
    });

    it('allows any signed-in user on a route without roles', async () => {
      const { cookie } = await signUp();

      await request(http())
        .get('/api/test-roles/signed-in')
        .set('Cookie', cookie)
        .expect(200);
    });

    it('answers 403 in JSend without the required role', async () => {
      const { cookie } = await signUp();

      const { body } = await request(http())
        .get('/api/test-roles/admin')
        .set('Cookie', cookie)
        .expect(403);

      expect(body.status).toBe('fail');
    });

    it('allows a user with the required role', async () => {
      const { email, cookie } = await signUp();
      const [created] = await db
        .select({ id: user.id })
        .from(user)
        .where(inArray(user.email, [email]));
      await app.get(AuthRepository).assignRole(created.id, 'ADMIN');

      await request(http())
        .get('/api/test-roles/admin')
        .set('Cookie', cookie)
        .expect(200);
    });

    it('denies an empty @RequireRoles(), even for an admin', async () => {
      const { email, cookie } = await signUp();
      const [created] = await db
        .select({ id: user.id })
        .from(user)
        .where(inArray(user.email, [email]));
      await app.get(AuthRepository).assignRole(created.id, 'ADMIN');

      await request(http())
        .get('/api/test-roles/nobody')
        .set('Cookie', cookie)
        .expect(403);
    });
  });
});
