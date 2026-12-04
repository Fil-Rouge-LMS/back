import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq, inArray, like } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/configure-app.js';
import type { Database } from './../src/db/db.module.js';
import { DRIZZLE } from './../src/db/db.module.js';
import { course, enrollment, user } from './../src/db/schema/index.js';
import { insertRoles, signUpAs } from './helpers.js';

const EMAIL_PREFIX = 'e2e-course-';
let counter = 0;
const nextEmail = () => `${EMAIL_PREFIX}${Date.now()}-${counter++}@example.com`;

const NEW_COURSE = {
  title: 'Premiers pas',
  description: 'Découvrir la souris.',
  theme: 'COMPUTER_BASICS',
  level: 'BEGINNER',
};

type Account = { id: string; cookie: string[] };

describe('Course management (e2e)', () => {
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
    // course.creator_id has no cascade: delete the courses first
    const testUsers = db
      .select({ id: user.id })
      .from(user)
      .where(like(user.email, `${EMAIL_PREFIX}%`));
    await db.delete(course).where(inArray(course.creatorId, testUsers));
    await db.delete(user).where(like(user.email, `${EMAIL_PREFIX}%`));
    await app.close();
  });

  async function createCourse(account: Account, body: object = NEW_COURSE) {
    const { body: response } = await http()
      .post('/api/catalogue/courses')
      .set('Cookie', account.cookie)
      .send(body)
      .expect(201);
    return response.data as { id: string; creatorId: string; status: string };
  }

  describe('access by role', () => {
    it('answers 401 without a session', async () => {
      await http().post('/api/catalogue/courses').send(NEW_COURSE).expect(401);
      await http().get('/api/catalogue/courses/mine').expect(401);
    });

    it('answers 403 to a student', async () => {
      await http()
        .post('/api/catalogue/courses')
        .set('Cookie', student.cookie)
        .send(NEW_COURSE)
        .expect(403);
      await http()
        .get('/api/catalogue/courses/mine')
        .set('Cookie', student.cookie)
        .expect(403);
    });
  });

  describe('POST /api/catalogue/courses', () => {
    it('creates a draft owned by the teacher', async () => {
      const created = await createCourse(teacherA);

      expect(created).toMatchObject({
        ...NEW_COURSE,
        status: 'DRAFT',
        visibility: 'PUBLIC',
        creatorId: teacherA.id,
      });
      expect(created).not.toHaveProperty('deletedAt');
    });

    it('lets an admin create a course', async () => {
      const created = await createCourse(admin);

      expect(created.creatorId).toBe(admin.id);
    });

    it('answers 400 in JSend with one message per field', async () => {
      const { body } = await http()
        .post('/api/catalogue/courses')
        .set('Cookie', teacherA.cookie)
        .send({ title: ' ', theme: 'COOKING' })
        .expect(400);

      expect(body).toEqual({
        status: 'fail',
        data: {
          title: 'Saisissez un titre.',
          theme: 'Choisissez une thématique.',
          level: 'Choisissez un niveau.',
        },
      });
    });

    it.each([
      ['status', { status: 'PUBLISHED' }],
      ['creatorId', { creatorId: 'someone-else' }],
    ])('refuses %s sent by the client', async (_label, extra) => {
      await http()
        .post('/api/catalogue/courses')
        .set('Cookie', teacherA.cookie)
        .send({ ...NEW_COURSE, ...extra })
        .expect(400);
    });
  });

  describe('GET /api/catalogue/courses/mine', () => {
    // A teacher of their own, so that the counts only see the courses below.
    let teacher: Account;
    let draftWithProgram: string;
    let published: string;
    let archived: string;
    let deleted: string;

    const mine = (account: Account, query: string = '') =>
      http()
        .get(`/api/catalogue/courses/mine${query}`)
        .set('Cookie', account.cookie);

    const setStatus = (id: string, status: 'PUBLISHED' | 'ARCHIVED') =>
      db.update(course).set({ status }).where(eq(course.id, id));

    beforeAll(async () => {
      teacher = await signUpAs(app, nextEmail(), 'TEACHER');

      // 2 modules, 3 lessons
      draftWithProgram = (await createCourse(teacher)).id;
      for (const lessonCount of [2, 1]) {
        const { body } = await http()
          .post(`/api/catalogue/courses/${draftWithProgram}/modules`)
          .set('Cookie', teacher.cookie)
          .send({ title: 'Module' })
          .expect(201);
        for (let i = 0; i < lessonCount; i++) {
          await http()
            .post(`/api/catalogue/modules/${body.data.id}/lessons`)
            .set('Cookie', teacher.cookie)
            .send({ title: 'Leçon' })
            .expect(201);
        }
      }
      await createCourse(teacher);
      published = (await createCourse(teacher)).id;
      await setStatus(published, 'PUBLISHED');
      archived = (await createCourse(teacher)).id;
      await setStatus(archived, 'ARCHIVED');
      deleted = (await createCourse(teacher)).id;
      await db
        .update(course)
        .set({ deletedAt: new Date() })
        .where(eq(course.id, deleted));
    });

    it('returns one page with the tab counts, without archived or deleted courses', async () => {
      const { body } = await mine(teacher).expect(200);

      expect(body.status).toBe('success');
      expect(body.data).toMatchObject({
        total: 3,
        page: 1,
        limit: 10,
        totalPages: 1,
        counts: { all: 3, published: 1, draft: 2 },
      });
      const ids = body.data.items.map((c: { id: string }) => c.id);
      expect(ids).toHaveLength(3);
      expect(ids).not.toContain(archived);
      expect(ids).not.toContain(deleted);
    });

    it('gives the number of modules and lessons of each course', async () => {
      const { body } = await mine(teacher).expect(200);
      type Item = { id: string; moduleCount: number; lessonCount: number };
      const items = body.data.items as Item[];

      expect(items.find((c) => c.id === draftWithProgram)).toMatchObject({
        moduleCount: 2,
        lessonCount: 3,
      });
      expect(items.find((c) => c.id === published)).toMatchObject({
        moduleCount: 0,
        lessonCount: 0,
      });
      expect(items[0]).not.toHaveProperty('deletedAt');
    });

    it('filters by status and keeps the counts of every tab', async () => {
      const { body } = await mine(teacher, '?status=PUBLISHED').expect(200);

      expect(body.data.items.map((c: { id: string }) => c.id)).toEqual([
        published,
      ]);
      expect(body.data.total).toBe(1);
      expect(body.data.counts).toEqual({ all: 3, published: 1, draft: 2 });
    });

    it('pages the courses, newest first, without overlap', async () => {
      const first = await mine(teacher, '?limit=2').expect(200);
      const second = await mine(teacher, '?limit=2&page=2').expect(200);

      expect(first.body.data).toMatchObject({ limit: 2, totalPages: 2 });
      expect(first.body.data.items).toHaveLength(2);
      expect(second.body.data.items).toHaveLength(1);
      const ids = [...first.body.data.items, ...second.body.data.items].map(
        (c: { id: string }) => c.id,
      );
      expect(new Set(ids).size).toBe(3);
      // the last one created comes first
      expect(ids[0]).toBe(published);
    });

    it('lists only their own courses to a teacher, every course to an admin', async () => {
      const ofA = await createCourse(teacherA);
      const ofB = await createCourse(teacherB);

      const forA = await mine(teacherA, '?limit=50').expect(200);
      const idsForA = forA.body.data.items.map((c: { id: string }) => c.id);
      expect(idsForA).toContain(ofA.id);
      expect(idsForA).not.toContain(ofB.id);

      const forAdmin = await mine(admin, '?limit=50').expect(200);
      const idsForAdmin = forAdmin.body.data.items.map(
        (c: { id: string }) => c.id,
      );
      expect(idsForAdmin).toEqual(expect.arrayContaining([ofA.id, ofB.id]));
    });

    it('answers 400 in JSend to an invalid query', async () => {
      const { body } = await mine(teacher, '?status=ARCHIVED&limit=51').expect(
        400,
      );

      expect(body).toEqual({
        status: 'fail',
        data: {
          status: 'Statut inconnu.',
          limit: 'La limite doit être comprise entre 1 et 50.',
        },
      });
    });
  });

  describe('ownership', () => {
    it('hides the draft of another teacher and refuses PATCH and DELETE', async () => {
      const { id } = await createCourse(teacherA);
      const path = `/api/catalogue/courses/${id}`;

      // reading answers 404, so that a draft is not revealed
      await http().get(path).set('Cookie', teacherB.cookie).expect(404);
      await http()
        .patch(path)
        .set('Cookie', teacherB.cookie)
        .send({ title: 'Piraté' })
        .expect(403);
      const { body } = await http()
        .delete(path)
        .set('Cookie', teacherB.cookie)
        .expect(403);
      expect(body).toEqual({
        status: 'fail',
        data: { message: 'Vous ne pouvez gérer que vos propres cours.' },
      });
    });

    it('lets the owner read and update the course', async () => {
      const { id } = await createCourse(teacherA);
      const path = `/api/catalogue/courses/${id}`;

      await http().get(path).set('Cookie', teacherA.cookie).expect(200);
      const { body } = await http()
        .patch(path)
        .set('Cookie', teacherA.cookie)
        .send({ title: ' Nouveau titre ', visibility: 'PRIVATE' })
        .expect(200);
      expect(body.data).toMatchObject({
        title: 'Nouveau titre',
        visibility: 'PRIVATE',
        status: 'DRAFT',
      });
    });

    it('lets an admin update and delete the course of a teacher', async () => {
      const { id } = await createCourse(teacherA);
      const path = `/api/catalogue/courses/${id}`;

      await http()
        .patch(path)
        .set('Cookie', admin.cookie)
        .send({ level: 'ADVANCED' })
        .expect(200);
      const { body } = await http()
        .delete(path)
        .set('Cookie', admin.cookie)
        .expect(200);
      expect(body).toEqual({ status: 'success', data: null });
    });

    it('refuses an empty PATCH', async () => {
      const { id } = await createCourse(teacherA);

      await http()
        .patch(`/api/catalogue/courses/${id}`)
        .set('Cookie', teacherA.cookie)
        .send({})
        .expect(400);
    });
  });

  describe('soft delete', () => {
    it('hides the course but keeps the row and the enrollments', async () => {
      const { id } = await createCourse(teacherA);
      const path = `/api/catalogue/courses/${id}`;
      await db.insert(enrollment).values({ userId: student.id, courseId: id });

      await http().delete(path).set('Cookie', teacherA.cookie).expect(200);

      await http().get(path).set('Cookie', teacherA.cookie).expect(404);
      await http()
        .patch(path)
        .set('Cookie', teacherA.cookie)
        .send({ title: 'x' })
        .expect(404);
      await http().delete(path).set('Cookie', teacherA.cookie).expect(404);

      const mine = await http()
        .get('/api/catalogue/courses/mine?limit=50')
        .set('Cookie', teacherA.cookie)
        .expect(200);
      expect(
        mine.body.data.items.map((c: { id: string }) => c.id),
      ).not.toContain(id);

      const [row] = await db
        .select({ deletedAt: course.deletedAt })
        .from(course)
        .where(eq(course.id, id));
      expect(row.deletedAt).toBeInstanceOf(Date);
      const enrollments = await db
        .select()
        .from(enrollment)
        .where(eq(enrollment.courseId, id));
      expect(enrollments).toHaveLength(1);
    });
  });

  describe(':courseId', () => {
    it('answers 400 in JSend for an id that is not a uuid', async () => {
      const { body } = await http()
        .get('/api/catalogue/courses/not-a-uuid')
        .set('Cookie', teacherA.cookie)
        .expect(400);

      expect(body).toEqual({
        status: 'fail',
        data: { courseId: 'Identifiant invalide.' },
      });
    });

    it('answers 404 for an unknown course', async () => {
      const { body } = await http()
        .get('/api/catalogue/courses/00000000-0000-4000-8000-000000000000')
        .set('Cookie', admin.cookie)
        .expect(404);

      expect(body.data.message).toBe('Cours introuvable.');
    });
  });
});
