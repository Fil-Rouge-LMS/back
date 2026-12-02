import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq, inArray, like } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/configure-app.js';
import type { Database } from './../src/db/db.module.js';
import { DRIZZLE } from './../src/db/db.module.js';
import { course, user } from './../src/db/schema/index.js';
import { insertRoles, signUpAs } from './helpers.js';

const EMAIL_PREFIX = 'e2e-module-';
let counter = 0;
const nextEmail = () => `${EMAIL_PREFIX}${Date.now()}-${counter++}@example.com`;

const NEW_COURSE = {
  title: 'Premiers pas',
  theme: 'COMPUTER_BASICS',
  level: 'BEGINNER',
};
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

type Account = { id: string; cookie: string[] };

describe('Module management (e2e)', () => {
  let app: INestApplication<App>;
  let db: Database;
  let teacherA: Account;
  let teacherB: Account;
  let admin: Account;
  let student: Account;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get<Database>(DRIZZLE);
    await insertRoles(db);

    teacherA = await signUpAs(app, nextEmail(), 'TEACHER');
    teacherB = await signUpAs(app, nextEmail(), 'TEACHER');
    admin = await signUpAs(app, nextEmail(), 'ADMIN');
    student = await signUpAs(app, nextEmail(), 'STUDENT');
  });

  afterAll(async () => {
    // course.creator_id has no cascade: delete the courses first (their
    // modules go with them)
    const testUsers = db
      .select({ id: user.id })
      .from(user)
      .where(like(user.email, `${EMAIL_PREFIX}%`));
    await db.delete(course).where(inArray(course.creatorId, testUsers));
    await db.delete(user).where(like(user.email, `${EMAIL_PREFIX}%`));
    await app.close();
  });

  async function createCourse(account: Account) {
    const { body } = await http()
      .post('/api/catalogue/courses')
      .set('Cookie', account.cookie)
      .send(NEW_COURSE)
      .expect(201);
    return body.data as { id: string };
  }

  const modulesOf = (courseId: string) =>
    `/api/catalogue/courses/${courseId}/modules`;

  async function createModule(account: Account, title = 'Module 1') {
    const { id: courseId } = await createCourse(account);
    const { body } = await http()
      .post(modulesOf(courseId))
      .set('Cookie', account.cookie)
      .send({ title })
      .expect(201);
    return body.data as { id: string; courseId: string; position: number };
  }

  describe('POST /api/catalogue/courses/:courseId/modules', () => {
    it('adds the modules at the end, from position 1', async () => {
      const { id: courseId } = await createCourse(teacherA);

      const { body: first } = await http()
        .post(modulesOf(courseId))
        .set('Cookie', teacherA.cookie)
        .send({ title: '  Découvrir la souris  ' })
        .expect(201);
      const { body: second } = await http()
        .post(modulesOf(courseId))
        .set('Cookie', teacherA.cookie)
        .send({ title: 'Le clavier' })
        .expect(201);

      expect(first).toEqual({
        status: 'success',
        data: {
          id: expect.any(String),
          title: 'Découvrir la souris',
          position: 1,
          courseId,
          coverImageId: null,
        },
      });
      expect(second.data).toMatchObject({ title: 'Le clavier', position: 2 });
    });

    it('numbers the modules of each course separately', async () => {
      const { id: courseId } = await createCourse(teacherA);

      const { body } = await http()
        .post(modulesOf(courseId))
        .set('Cookie', teacherA.cookie)
        .send({ title: 'Module 1' })
        .expect(201);

      expect(body.data.position).toBe(1);
    });

    it('lets an admin add a module to the course of a teacher', async () => {
      const { id: courseId } = await createCourse(teacherA);

      await http()
        .post(modulesOf(courseId))
        .set('Cookie', admin.cookie)
        .send({ title: 'Module 1' })
        .expect(201);
    });

    it('answers 401 without a session', async () => {
      await http()
        .post(modulesOf(UNKNOWN_ID))
        .send({ title: 'Module 1' })
        .expect(401);
    });

    it('answers 403 to a student', async () => {
      const { id: courseId } = await createCourse(teacherA);

      await http()
        .post(modulesOf(courseId))
        .set('Cookie', student.cookie)
        .send({ title: 'Module 1' })
        .expect(403);
    });

    it('answers 403 to another teacher', async () => {
      const { id: courseId } = await createCourse(teacherA);

      const { body } = await http()
        .post(modulesOf(courseId))
        .set('Cookie', teacherB.cookie)
        .send({ title: 'Module 1' })
        .expect(403);

      expect(body).toEqual({
        status: 'fail',
        data: { message: 'Vous ne pouvez gérer que vos propres cours.' },
      });
    });

    it('answers 404 for an unknown course', async () => {
      const { body } = await http()
        .post(modulesOf(UNKNOWN_ID))
        .set('Cookie', teacherA.cookie)
        .send({ title: 'Module 1' })
        .expect(404);

      expect(body).toEqual({
        status: 'fail',
        data: { message: 'Cours introuvable.' },
      });
    });

    it('answers 404 for a deleted course', async () => {
      const { id: courseId } = await createCourse(teacherA);
      await http()
        .delete(`/api/catalogue/courses/${courseId}`)
        .set('Cookie', teacherA.cookie)
        .expect(200);

      await http()
        .post(modulesOf(courseId))
        .set('Cookie', teacherA.cookie)
        .send({ title: 'Module 1' })
        .expect(404);
    });

    it('answers 400 when the course id is not a UUID', async () => {
      const { body } = await http()
        .post(modulesOf('abc'))
        .set('Cookie', teacherA.cookie)
        .send({ title: 'Module 1' })
        .expect(400);

      expect(body).toEqual({
        status: 'fail',
        data: { courseId: 'Identifiant invalide.' },
      });
    });

    it('answers 400 for a blank title or a field set by the server', async () => {
      const { id: courseId } = await createCourse(teacherA);

      const { body } = await http()
        .post(modulesOf(courseId))
        .set('Cookie', teacherA.cookie)
        .send({ title: '   ', position: 5 })
        .expect(400);

      expect(body).toEqual({
        status: 'fail',
        data: {
          title: 'Saisissez un titre.',
          body: 'Ce champ ne peut pas être modifié.',
        },
      });
    });
  });

  describe('PATCH /api/catalogue/modules/:moduleId', () => {
    it('renames the module and keeps its position', async () => {
      const created = await createModule(teacherA);

      const { body } = await http()
        .patch(`/api/catalogue/modules/${created.id}`)
        .set('Cookie', teacherA.cookie)
        .send({ title: '  Nouveau titre  ' })
        .expect(200);

      expect(body).toEqual({
        status: 'success',
        data: {
          id: created.id,
          title: 'Nouveau titre',
          position: created.position,
          courseId: created.courseId,
          coverImageId: null,
        },
      });
    });

    it('lets an admin rename the module of a teacher', async () => {
      const created = await createModule(teacherA);

      await http()
        .patch(`/api/catalogue/modules/${created.id}`)
        .set('Cookie', admin.cookie)
        .send({ title: 'Nouveau titre' })
        .expect(200);
    });

    it('answers 401 without a session', async () => {
      await http()
        .patch(`/api/catalogue/modules/${UNKNOWN_ID}`)
        .send({ title: 'Nouveau titre' })
        .expect(401);
    });

    it('answers 403 to a student', async () => {
      const created = await createModule(teacherA);

      await http()
        .patch(`/api/catalogue/modules/${created.id}`)
        .set('Cookie', student.cookie)
        .send({ title: 'Nouveau titre' })
        .expect(403);
    });

    it('answers 403 to another teacher', async () => {
      const created = await createModule(teacherA);

      await http()
        .patch(`/api/catalogue/modules/${created.id}`)
        .set('Cookie', teacherB.cookie)
        .send({ title: 'Nouveau titre' })
        .expect(403);
    });

    it('answers 404 for an unknown module', async () => {
      const { body } = await http()
        .patch(`/api/catalogue/modules/${UNKNOWN_ID}`)
        .set('Cookie', teacherA.cookie)
        .send({ title: 'Nouveau titre' })
        .expect(404);

      expect(body).toEqual({
        status: 'fail',
        data: { message: 'Module introuvable.' },
      });
    });

    it('answers 404 when the course of the module was deleted', async () => {
      const created = await createModule(teacherA);
      await http()
        .delete(`/api/catalogue/courses/${created.courseId}`)
        .set('Cookie', teacherA.cookie)
        .expect(200);

      await http()
        .patch(`/api/catalogue/modules/${created.id}`)
        .set('Cookie', teacherA.cookie)
        .send({ title: 'Nouveau titre' })
        .expect(404);
    });

    it('answers 400 when the module id is not a UUID', async () => {
      await http()
        .patch('/api/catalogue/modules/abc')
        .set('Cookie', teacherA.cookie)
        .send({ title: 'Nouveau titre' })
        .expect(400);
    });

    it('answers 400 for a missing title or a field set by the server', async () => {
      const created = await createModule(teacherA);

      const { body } = await http()
        .patch(`/api/catalogue/modules/${created.id}`)
        .set('Cookie', teacherA.cookie)
        .send({ position: 3 })
        .expect(400);

      expect(body).toEqual({
        status: 'fail',
        data: {
          title: 'Saisissez un titre.',
          body: 'Ce champ ne peut pas être modifié.',
        },
      });
    });
  });

  describe('DELETE /api/catalogue/modules/:moduleId', () => {
    const deleteModule = (moduleId: string, account?: Account) => {
      const call = http().delete(`/api/catalogue/modules/${moduleId}`);
      return account ? call.set('Cookie', account.cookie) : call;
    };

    async function addModules(account: Account, courseId: string, n: number) {
      const ids: string[] = [];
      for (let i = 1; i <= n; i++) {
        const { body } = await http()
          .post(modulesOf(courseId))
          .set('Cookie', account.cookie)
          .send({ title: `Module ${i}` })
          .expect(201);
        ids.push(body.data.id);
      }
      return ids;
    }

    const publish = (courseId: string) =>
      db
        .update(course)
        .set({ status: 'PUBLISHED' })
        .where(eq(course.id, courseId));

    it('deletes the module and leaves a gap in the positions', async () => {
      const { id: courseId } = await createCourse(teacherA);
      const [, second] = await addModules(teacherA, courseId, 3);

      const { body } = await deleteModule(second, teacherA).expect(200);
      expect(body).toEqual({ status: 'success', data: null });

      const { body: program } = await http()
        .get(`/api/catalogue/courses/${courseId}`)
        .set('Cookie', teacherA.cookie)
        .expect(200);
      const positions = (program.data.modules as { position: number }[]).map(
        (m) => m.position,
      );
      expect(positions).toEqual([1, 3]);

      const { body: added } = await http()
        .post(modulesOf(courseId))
        .set('Cookie', teacherA.cookie)
        .send({ title: 'Module 4' })
        .expect(201);
      expect(added.data.position).toBe(4);
    });

    it('lets an admin delete the module of a teacher', async () => {
      const created = await createModule(teacherA);

      await deleteModule(created.id, admin).expect(200);
    });

    it('deletes a module of a published course that keeps another one', async () => {
      const { id: courseId } = await createCourse(teacherA);
      const [first] = await addModules(teacherA, courseId, 2);
      await publish(courseId);

      await deleteModule(first, teacherA).expect(200);
    });

    it('answers 409 for the last module of a published course', async () => {
      const { id: courseId } = await createCourse(teacherA);
      const [only] = await addModules(teacherA, courseId, 1);
      await publish(courseId);

      const { body } = await deleteModule(only, teacherA).expect(409);

      expect(body).toEqual({
        status: 'fail',
        data: { message: 'Un cours publié doit garder au moins un module.' },
      });
    });

    it('deletes the last module of a draft', async () => {
      const created = await createModule(teacherA);

      await deleteModule(created.id, teacherA).expect(200);
    });

    it('answers 401 without a session', async () => {
      await deleteModule(UNKNOWN_ID).expect(401);
    });

    it('answers 403 to a student', async () => {
      const created = await createModule(teacherA);

      await deleteModule(created.id, student).expect(403);
    });

    it('answers 403 to another teacher', async () => {
      const created = await createModule(teacherA);

      await deleteModule(created.id, teacherB).expect(403);
    });

    it('answers 404 for an unknown or already deleted module', async () => {
      const created = await createModule(teacherA);
      await deleteModule(created.id, teacherA).expect(200);

      await deleteModule(created.id, teacherA).expect(404);
      await deleteModule(UNKNOWN_ID, teacherA).expect(404);
    });

    it('answers 400 when the module id is not a UUID', async () => {
      await deleteModule('abc', teacherA).expect(400);
    });
  });
});
