import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { inArray, like } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/configure-app.js';
import type { Database } from './../src/db/db.module.js';
import { DRIZZLE } from './../src/db/db.module.js';
import {
  course,
  courseModule,
  lesson,
  type NewCourse,
  user,
} from './../src/db/schema/index.js';
import { insertRoles, signUpAs } from './helpers.js';

const EMAIL_PREFIX = 'e2e-browse-';
let counter = 0;
const nextEmail = () => `${EMAIL_PREFIX}${Date.now()}-${counter++}@example.com`;

// Every course of this file has this word in its title: searching for it
// isolates them from the other courses of the database.
const MARKER = `zcatalogue${Date.now()}`;

type Account = { id: string; cookie: string[] };

describe('Public catalogue (e2e)', () => {
  let app: INestApplication<App>;
  let db: Database;
  let teacherA: Account;
  let teacherB: Account;
  let admin: Account;
  const http = () => request(app.getHttpServer());
  const ids: Record<string, string> = {};

  async function insertCourse(
    key: string,
    values: Partial<NewCourse> & { title: string },
  ) {
    const [created] = await db
      .insert(course)
      .values({
        theme: 'COMPUTER_BASICS',
        level: 'BEGINNER',
        status: 'PUBLISHED',
        visibility: 'PUBLIC',
        creatorId: teacherA.id,
        ...values,
        title: `${MARKER} ${values.title}`,
      })
      .returning({ id: course.id });
    ids[key] = created.id;
  }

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

    // listed, from the oldest to the most recent
    await insertCourse('basics', { title: 'Souris et clavier' });
    await insertCourse('web', {
      title: 'Naviguer sur le web',
      theme: 'INTERNET_BASICS',
    });
    await insertCourse('code', {
      title: 'Premier programme',
      description: 'Variables 100% expliquées',
      theme: 'PROGRAMMING_BASICS',
      level: 'ADVANCED',
    });
    // never listed
    await insertCourse('draft', { title: 'Brouillon', status: 'DRAFT' });
    await insertCourse('private', { title: 'Privé', visibility: 'PRIVATE' });
    await insertCourse('archived', { title: 'Archivé', status: 'ARCHIVED' });
    await insertCourse('deleted', { title: 'Supprimé', deletedAt: new Date() });

    // program of "basics", inserted out of order on purpose
    const [second, first] = await db
      .insert(courseModule)
      .values([
        { title: 'Le clavier', position: 2, courseId: ids.basics },
        { title: 'La souris', position: 1, courseId: ids.basics },
      ])
      .returning({ id: courseModule.id });
    await db.insert(lesson).values([
      {
        title: 'Le double clic',
        position: 2,
        estimatedMinutes: 10,
        moduleId: first.id,
        content: { type: 'doc' },
      },
      {
        title: 'Le clic gauche',
        position: 1,
        estimatedMinutes: 5,
        moduleId: first.id,
        content: { type: 'doc' },
      },
      {
        title: 'Les touches',
        position: 1,
        moduleId: second.id,
        content: { type: 'doc' },
      },
    ]);
  });

  afterAll(async () => {
    const testUsers = db
      .select({ id: user.id })
      .from(user)
      .where(like(user.email, `${EMAIL_PREFIX}%`));
    await db.delete(course).where(inArray(course.creatorId, testUsers));
    await db.delete(user).where(like(user.email, `${EMAIL_PREFIX}%`));
    await app.close();
  });

  const browse = (query: Record<string, string | number> = {}) =>
    http()
      .get('/api/catalogue/courses')
      .query({ q: MARKER, ...query });

  describe('GET /api/catalogue/courses', () => {
    it('lists only published, public and active courses, without a session', async () => {
      const { body } = await browse().expect(200);

      expect(body.status).toBe('success');
      expect(body.data.items.map((c: { id: string }) => c.id)).toEqual([
        ids.code,
        ids.web,
        ids.basics,
      ]);
    });

    it('gives the totals of each card and hides the internal fields', async () => {
      const { body } = await browse().expect(200);
      const basics = body.data.items.find(
        (c: { id: string }) => c.id === ids.basics,
      );

      expect(basics).toMatchObject({
        moduleCount: 2,
        lessonCount: 3,
        totalMinutes: 15,
      });
      expect(basics).not.toHaveProperty('status');
      expect(basics).not.toHaveProperty('deletedAt');
      expect(basics).not.toHaveProperty('creatorId');
    });

    it('paginates the results', async () => {
      const first = await browse({ limit: 2, page: 1 }).expect(200);
      expect(first.body.data).toMatchObject({
        total: 3,
        page: 1,
        limit: 2,
        totalPages: 2,
      });
      expect(first.body.data.items).toHaveLength(2);

      const second = await browse({ limit: 2, page: 2 }).expect(200);
      expect(second.body.data.items.map((c: { id: string }) => c.id)).toEqual([
        ids.basics,
      ]);

      const beyond = await browse({ limit: 2, page: 3 }).expect(200);
      expect(beyond.body.data.items).toEqual([]);
      expect(beyond.body.data.total).toBe(3);
    });

    it('filters by theme and level, and counts the options of each filter', async () => {
      const { body } = await browse({ level: 'BEGINNER' }).expect(200);

      expect(body.data.items.map((c: { id: string }) => c.id)).toEqual([
        ids.web,
        ids.basics,
      ]);
      // theme counts apply the level filter; level counts ignore it
      expect(body.data.facets).toEqual({
        theme: { COMPUTER_BASICS: 1, INTERNET_BASICS: 1 },
        level: { BEGINNER: 2, ADVANCED: 1 },
      });

      const byTheme = await browse({ theme: 'PROGRAMMING_BASICS' }).expect(200);
      expect(byTheme.body.data.items.map((c: { id: string }) => c.id)).toEqual([
        ids.code,
      ]);
    });

    it('searches the title and the description, % included literally', async () => {
      const inDescription = await http()
        .get('/api/catalogue/courses')
        .query({ q: '100% expliquées' })
        .expect(200);
      expect(
        inDescription.body.data.items.map((c: { id: string }) => c.id),
      ).toContain(ids.code);

      const wildcard = await browse({ q: `${MARKER}%clavier` }).expect(200);
      expect(wildcard.body.data.items).toEqual([]);
    });

    it('answers 400 in JSend for an invalid query', async () => {
      const { body } = await http()
        .get('/api/catalogue/courses')
        .query({ page: 0, limit: 500, level: 'EXPERT' })
        .expect(400);

      expect(body).toEqual({
        status: 'fail',
        data: {
          page: 'La page doit être un nombre entier positif.',
          limit: 'La limite doit être comprise entre 1 et 50.',
          level: 'Niveau inconnu.',
        },
      });
    });
  });

  describe('GET /api/catalogue/courses/:courseId', () => {
    it('shows a listed course to a visitor, with its program in order', async () => {
      const { body } = await http()
        .get(`/api/catalogue/courses/${ids.basics}`)
        .expect(200);

      expect(body.data).toMatchObject({
        id: ids.basics,
        creator: { id: teacherA.id, name: 'Test TEACHER' },
        modules: [
          {
            title: 'La souris',
            position: 1,
            lessons: [
              { title: 'Le clic gauche', position: 1, estimatedMinutes: 5 },
              { title: 'Le double clic', position: 2, estimatedMinutes: 10 },
            ],
          },
          {
            title: 'Le clavier',
            position: 2,
            lessons: [{ title: 'Les touches', estimatedMinutes: null }],
          },
        ],
      });
      expect(body.data).not.toHaveProperty('deletedAt');
      // titles only: the content of a lesson is not public
      expect(body.data.modules[0].lessons[0]).not.toHaveProperty('content');
    });

    it.each(['draft', 'private', 'archived', 'deleted'])(
      'answers 404 to a visitor for a %s course',
      async (key) => {
        await http().get(`/api/catalogue/courses/${ids[key]}`).expect(404);
      },
    );

    it('shows a draft to its creator and to an admin, not to another teacher', async () => {
      const path = `/api/catalogue/courses/${ids.draft}`;

      await http().get(path).set('Cookie', teacherA.cookie).expect(200);
      await http().get(path).set('Cookie', admin.cookie).expect(200);
      await http().get(path).set('Cookie', teacherB.cookie).expect(404);
    });

    it('treats an invalid cookie as a visitor', async () => {
      await http()
        .get(`/api/catalogue/courses/${ids.basics}`)
        .set('Cookie', 'better-auth.session_token=invalid')
        .expect(200);
      await http()
        .get(`/api/catalogue/courses/${ids.draft}`)
        .set('Cookie', 'better-auth.session_token=invalid')
        .expect(404);
    });

    it('never shows a deleted course, even to an admin', async () => {
      await http()
        .get(`/api/catalogue/courses/${ids.deleted}`)
        .set('Cookie', admin.cookie)
        .expect(404);
    });
  });
});
