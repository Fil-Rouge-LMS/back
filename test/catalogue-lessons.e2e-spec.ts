import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { eq, inArray, like } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from './../src/app.module.js';
import { configureApp } from './../src/configure-app.js';
import type { Database } from './../src/db/db.module.js';
import { DRIZZLE } from './../src/db/db.module.js';
import { course, image, user } from './../src/db/schema/index.js';
import { insertRoles, signUpAs } from './helpers.js';

const EMAIL_PREFIX = 'e2e-lesson-';
let counter = 0;
const nextEmail = () => `${EMAIL_PREFIX}${Date.now()}-${counter++}@example.com`;

const NEW_COURSE = {
  title: 'Premiers pas',
  theme: 'COMPUTER_BASICS',
  level: 'BEGINNER',
};
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

type Account = { id: string; cookie: string[] };

describe('Lesson management (e2e)', () => {
  let app: INestApplication<App>;
  let db: Database;
  let teacherA: Account;
  let teacherB: Account;
  let admin: Account;
  let student: Account;
  const imageIds: string[] = [];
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
    const testUsers = db
      .select({ id: user.id })
      .from(user)
      .where(like(user.email, `${EMAIL_PREFIX}%`));
    await db.delete(course).where(inArray(course.creatorId, testUsers));
    if (imageIds.length > 0) {
      await db.delete(image).where(inArray(image.id, imageIds));
    }
    await db.delete(user).where(like(user.email, `${EMAIL_PREFIX}%`));
    await app.close();
  });

  // A module in a new course of the account.
  async function createModule(account: Account) {
    const { body: created } = await http()
      .post('/api/catalogue/courses')
      .set('Cookie', account.cookie)
      .send(NEW_COURSE)
      .expect(201);
    const courseId = created.data.id as string;
    const { body } = await http()
      .post(`/api/catalogue/courses/${courseId}/modules`)
      .set('Cookie', account.cookie)
      .send({ title: 'Module 1' })
      .expect(201);
    return { courseId, moduleId: body.data.id as string };
  }

  // An image row as POST /media/images records it: no lesson yet.
  async function insertImage() {
    const [row] = await db
      .insert(image)
      .values({ storageKey: `images/${randomUUID()}.png`, alt: 'Une souris' })
      .returning({ id: image.id });
    imageIds.push(row.id);
    return row.id;
  }

  const lessonsOf = (moduleId: string) =>
    `/api/catalogue/modules/${moduleId}/lessons`;

  const createLesson = (moduleId: string, body: object, account?: Account) => {
    const call = http().post(lessonsOf(moduleId)).send(body);
    return account ? call.set('Cookie', account.cookie) : call;
  };

  describe('POST /api/catalogue/modules/:moduleId/lessons', () => {
    it('adds the lessons at the end, from position 1', async () => {
      const { moduleId } = await createModule(teacherA);
      const content = {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Bonjour' }] },
        ],
      };

      const { body: first } = await createLesson(
        moduleId,
        { title: '  La souris  ', content, estimatedMinutes: 10 },
        teacherA,
      ).expect(201);
      const { body: second } = await createLesson(
        moduleId,
        { title: 'Le clic' },
        teacherA,
      ).expect(201);

      expect(first).toEqual({
        status: 'success',
        data: {
          id: expect.any(String),
          title: 'La souris',
          content,
          estimatedMinutes: 10,
          position: 1,
          moduleId,
        },
      });
      expect(second.data).toMatchObject({
        title: 'Le clic',
        content: { type: 'doc', content: [] },
        estimatedMinutes: null,
        position: 2,
      });
    });

    it('attaches the images of the content to the lesson', async () => {
      const { moduleId } = await createModule(teacherA);
      const imageId = await insertImage();

      const { body } = await createLesson(
        moduleId,
        {
          title: 'Avec image',
          content: {
            type: 'doc',
            content: [{ type: 'image', attrs: { imageId, alt: 'Une souris' } }],
          },
        },
        teacherA,
      ).expect(201);

      const [row] = await db
        .select({ lessonId: image.lessonId })
        .from(image)
        .where(eq(image.id, imageId));
      expect(row.lessonId).toBe(body.data.id);
    });

    it('does not take over a course cover or an image of another lesson', async () => {
      const { courseId, moduleId } = await createModule(teacherA);
      const coverId = await insertImage();
      await db
        .update(course)
        .set({ coverImageId: coverId })
        .where(eq(course.id, courseId));
      const takenId = await insertImage();
      const { body: owner } = await createLesson(
        moduleId,
        {
          title: 'Première',
          content: {
            type: 'doc',
            content: [{ type: 'image', attrs: { imageId: takenId } }],
          },
        },
        teacherA,
      ).expect(201);

      await createLesson(
        moduleId,
        {
          title: 'Seconde',
          content: {
            type: 'doc',
            content: [
              { type: 'image', attrs: { imageId: coverId } },
              { type: 'image', attrs: { imageId: takenId } },
            ],
          },
        },
        teacherA,
      ).expect(201);

      const rows = await db
        .select({ id: image.id, lessonId: image.lessonId })
        .from(image)
        .where(inArray(image.id, [coverId, takenId]));
      const lessonOf = Object.fromEntries(rows.map((r) => [r.id, r.lessonId]));
      expect(lessonOf[coverId]).toBeNull();
      expect(lessonOf[takenId]).toBe(owner.data.id);
    });

    it('lets an admin add a lesson to the module of a teacher', async () => {
      const { moduleId } = await createModule(teacherA);

      await createLesson(moduleId, { title: 'Leçon' }, admin).expect(201);
    });

    it('answers 401 without a session', async () => {
      await createLesson(UNKNOWN_ID, { title: 'Leçon' }).expect(401);
    });

    it('answers 403 to a student and to another teacher', async () => {
      const { moduleId } = await createModule(teacherA);

      await createLesson(moduleId, { title: 'Leçon' }, student).expect(403);
      await createLesson(moduleId, { title: 'Leçon' }, teacherB).expect(403);
    });

    it('answers 404 for an unknown module or a deleted course', async () => {
      const { body } = await createLesson(
        UNKNOWN_ID,
        { title: 'Leçon' },
        teacherA,
      ).expect(404);
      expect(body).toEqual({
        status: 'fail',
        data: { message: 'Module introuvable.' },
      });

      const { courseId, moduleId } = await createModule(teacherA);
      await http()
        .delete(`/api/catalogue/courses/${courseId}`)
        .set('Cookie', teacherA.cookie)
        .expect(200);
      await createLesson(moduleId, { title: 'Leçon' }, teacherA).expect(404);
    });

    it('answers 400 when the module id is not a UUID', async () => {
      await createLesson('abc', { title: 'Leçon' }, teacherA).expect(400);
    });

    it('answers 400 for invalid fields', async () => {
      const { moduleId } = await createModule(teacherA);

      const { body } = await createLesson(
        moduleId,
        {
          title: ' ',
          content: '<p>html</p>',
          estimatedMinutes: 2.5,
          position: 1,
        },
        teacherA,
      ).expect(400);

      expect(body).toEqual({
        status: 'fail',
        data: {
          title: 'Saisissez un titre.',
          content: 'Le contenu de la leçon est invalide.',
          estimatedMinutes: 'La durée doit être un nombre entier de minutes.',
          body: 'Ce champ ne peut pas être modifié.',
        },
      });
    });

    it('answers 400 for content that is not a Tiptap document', async () => {
      const { moduleId } = await createModule(teacherA);

      for (const content of [
        { type: 'paragraph' },
        { type: 'doc', content: 'texte' },
        { type: 'doc', content: [{ text: 'sans type' }] },
      ]) {
        await createLesson(
          moduleId,
          { title: 'Leçon', content },
          teacherA,
        ).expect(400);
      }
    });
  });

  describe('GET /api/catalogue/lessons/:lessonId', () => {
    const getLesson = (lessonId: string, account?: Account) => {
      const call = http().get(`/api/catalogue/lessons/${lessonId}`);
      return account ? call.set('Cookie', account.cookie) : call;
    };

    async function createLessonIn(account: Account) {
      const { courseId, moduleId } = await createModule(account);
      const { body } = await createLesson(
        moduleId,
        { title: 'La souris', estimatedMinutes: 5 },
        account,
      ).expect(201);
      return { courseId, moduleId, lessonId: body.data.id as string };
    }

    it('returns the lesson with its course to its manager', async () => {
      const { courseId, moduleId, lessonId } = await createLessonIn(teacherA);

      const { body } = await getLesson(lessonId, teacherA).expect(200);

      expect(body).toEqual({
        status: 'success',
        data: {
          id: lessonId,
          title: 'La souris',
          content: { type: 'doc', content: [] },
          estimatedMinutes: 5,
          position: 1,
          moduleId,
          courseId,
        },
      });
    });

    it('lets an admin read the lesson of a teacher', async () => {
      const { lessonId } = await createLessonIn(teacherA);

      await getLesson(lessonId, admin).expect(200);
    });

    it('answers 401 without a session', async () => {
      await getLesson(UNKNOWN_ID).expect(401);
    });

    it('answers 403 to a student and to another teacher', async () => {
      const { lessonId } = await createLessonIn(teacherA);

      await getLesson(lessonId, student).expect(403);
      await getLesson(lessonId, teacherB).expect(403);
    });

    it('answers 404 for an unknown lesson or a deleted course', async () => {
      const { body } = await getLesson(UNKNOWN_ID, teacherA).expect(404);
      expect(body).toEqual({
        status: 'fail',
        data: { message: 'Leçon introuvable.' },
      });

      const { courseId, lessonId } = await createLessonIn(teacherA);
      await http()
        .delete(`/api/catalogue/courses/${courseId}`)
        .set('Cookie', teacherA.cookie)
        .expect(200);
      await getLesson(lessonId, teacherA).expect(404);
    });

    it('answers 400 when the lesson id is not a UUID', async () => {
      await getLesson('abc', teacherA).expect(400);
    });
  });

  describe('PATCH /api/catalogue/lessons/:lessonId', () => {
    const patchLesson = (lessonId: string, body: object, account?: Account) => {
      const call = http()
        .patch(`/api/catalogue/lessons/${lessonId}`)
        .send(body);
      return account ? call.set('Cookie', account.cookie) : call;
    };
    const withImages = (...ids: string[]) => ({
      type: 'doc',
      content: ids.map((imageId) => ({ type: 'image', attrs: { imageId } })),
    });

    async function lessonOf(account: Account, body: object = {}) {
      const { courseId, moduleId } = await createModule(account);
      const { body: created } = await createLesson(
        moduleId,
        { title: 'La souris', estimatedMinutes: 5, ...body },
        account,
      ).expect(201);
      return { courseId, lessonId: created.data.id as string };
    }

    it('changes only the fields sent', async () => {
      const { courseId, lessonId } = await lessonOf(teacherA);

      const { body } = await patchLesson(
        lessonId,
        { title: '  Le clic  ' },
        teacherA,
      ).expect(200);

      expect(body.data).toMatchObject({
        id: lessonId,
        title: 'Le clic',
        estimatedMinutes: 5,
        position: 1,
        courseId,
      });
    });

    it('clears the duration with null', async () => {
      const { lessonId } = await lessonOf(teacherA);

      const { body } = await patchLesson(
        lessonId,
        { estimatedMinutes: null },
        teacherA,
      ).expect(200);

      expect(body.data.estimatedMinutes).toBeNull();
    });

    it('syncs the images with the new content', async () => {
      const kept = await insertImage();
      const removed = await insertImage();
      const added = await insertImage();
      const { lessonId } = await lessonOf(teacherA, {
        content: withImages(kept, removed),
      });

      await patchLesson(
        lessonId,
        { content: withImages(kept, added) },
        teacherA,
      ).expect(200);

      const rows = await db
        .select({ id: image.id, lessonId: image.lessonId })
        .from(image)
        .where(inArray(image.id, [kept, removed, added]));
      const lessonOfImage = Object.fromEntries(
        rows.map((r) => [r.id, r.lessonId]),
      );
      expect(lessonOfImage).toEqual({
        [kept]: lessonId,
        [removed]: null,
        [added]: lessonId,
      });
    });

    it('detaches every image when the content has none left', async () => {
      const imageId = await insertImage();
      const { lessonId } = await lessonOf(teacherA, {
        content: withImages(imageId),
      });

      await patchLesson(
        lessonId,
        { content: { type: 'doc', content: [] } },
        teacherA,
      ).expect(200);

      const [row] = await db
        .select({ lessonId: image.lessonId })
        .from(image)
        .where(eq(image.id, imageId));
      expect(row.lessonId).toBeNull();
    });

    it('keeps the images when only the title changes', async () => {
      const imageId = await insertImage();
      const { lessonId } = await lessonOf(teacherA, {
        content: withImages(imageId),
      });

      await patchLesson(lessonId, { title: 'Autre' }, teacherA).expect(200);

      const [row] = await db
        .select({ lessonId: image.lessonId })
        .from(image)
        .where(eq(image.id, imageId));
      expect(row.lessonId).toBe(lessonId);
    });

    it('lets an admin change the lesson of a teacher', async () => {
      const { lessonId } = await lessonOf(teacherA);

      await patchLesson(lessonId, { title: 'Autre' }, admin).expect(200);
    });

    it('answers 401, 403, 404 and 400 like the other routes', async () => {
      const { lessonId } = await lessonOf(teacherA);

      await patchLesson(lessonId, { title: 'Autre' }).expect(401);
      await patchLesson(lessonId, { title: 'Autre' }, student).expect(403);
      await patchLesson(lessonId, { title: 'Autre' }, teacherB).expect(403);
      await patchLesson(UNKNOWN_ID, { title: 'Autre' }, teacherA).expect(404);
      await patchLesson('abc', { title: 'Autre' }, teacherA).expect(400);
    });

    it('answers 400 for an empty body or invalid fields', async () => {
      const { lessonId } = await lessonOf(teacherA);

      const empty = await patchLesson(lessonId, {}, teacherA).expect(400);
      expect(empty.body.data).toEqual({ body: 'Modifiez au moins un champ.' });

      const invalid = await patchLesson(
        lessonId,
        { title: '', content: { type: 'paragraph' }, position: 2 },
        teacherA,
      ).expect(400);
      expect(invalid.body.data).toEqual({
        title: 'Saisissez un titre.',
        'content.type': 'Le contenu de la leçon est invalide.',
        body: 'Ce champ ne peut pas être modifié.',
      });
    });
  });

  describe('DELETE /api/catalogue/lessons/:lessonId', () => {
    const deleteLesson = (lessonId: string, account?: Account) => {
      const call = http().delete(`/api/catalogue/lessons/${lessonId}`);
      return account ? call.set('Cookie', account.cookie) : call;
    };

    async function lessonsIn(account: Account, n: number) {
      const { courseId, moduleId } = await createModule(account);
      const ids: string[] = [];
      for (let i = 1; i <= n; i++) {
        const { body } = await createLesson(
          moduleId,
          { title: `Leçon ${i}` },
          account,
        ).expect(201);
        ids.push(body.data.id);
      }
      return { courseId, moduleId, ids };
    }

    const publish = (courseId: string) =>
      db
        .update(course)
        .set({ status: 'PUBLISHED' })
        .where(eq(course.id, courseId));

    it('deletes the lesson and its image rows', async () => {
      const imageId = await insertImage();
      const { moduleId } = await createModule(teacherA);
      const { body: created } = await createLesson(
        moduleId,
        {
          title: 'Avec image',
          content: {
            type: 'doc',
            content: [{ type: 'image', attrs: { imageId } }],
          },
        },
        teacherA,
      ).expect(201);

      const { body } = await deleteLesson(created.data.id, teacherA).expect(
        200,
      );

      expect(body).toEqual({ status: 'success', data: null });
      const rows = await db
        .select({ id: image.id })
        .from(image)
        .where(eq(image.id, imageId));
      expect(rows).toEqual([]);
      await deleteLesson(created.data.id, teacherA).expect(404);
    });

    it('leaves a gap in the positions', async () => {
      const { moduleId, ids } = await lessonsIn(teacherA, 2);
      await deleteLesson(ids[0], teacherA).expect(200);

      const { body } = await createLesson(
        moduleId,
        { title: 'Leçon 3' },
        teacherA,
      ).expect(201);

      expect(body.data.position).toBe(3);
    });

    it('answers 409 for the last lesson of a module of a published course', async () => {
      const { courseId, ids } = await lessonsIn(teacherA, 2);
      await publish(courseId);

      await deleteLesson(ids[0], teacherA).expect(200);
      const { body } = await deleteLesson(ids[1], teacherA).expect(409);

      expect(body).toEqual({
        status: 'fail',
        data: {
          message:
            'Dans un cours publié, chaque module doit garder au moins une leçon.',
        },
      });
    });

    it('deletes the last lesson of a draft', async () => {
      const { ids } = await lessonsIn(teacherA, 1);

      await deleteLesson(ids[0], teacherA).expect(200);
    });

    it('lets an admin delete the lesson of a teacher', async () => {
      const { ids } = await lessonsIn(teacherA, 1);

      await deleteLesson(ids[0], admin).expect(200);
    });

    it('answers 401, 403, 404 and 400 like the other routes', async () => {
      const { ids } = await lessonsIn(teacherA, 1);

      await deleteLesson(ids[0]).expect(401);
      await deleteLesson(ids[0], student).expect(403);
      await deleteLesson(ids[0], teacherB).expect(403);
      await deleteLesson(UNKNOWN_ID, teacherA).expect(404);
      await deleteLesson('abc', teacherA).expect(400);
    });
  });

  describe('PUT /api/catalogue/modules/:moduleId/lessons/order', () => {
    const reorder = (
      moduleId: string,
      lessonIds: unknown,
      account?: Account,
    ) => {
      const call = http()
        .put(`${lessonsOf(moduleId)}/order`)
        .send({ lessonIds });
      return account ? call.set('Cookie', account.cookie) : call;
    };

    async function moduleWithLessons(account: Account, n: number) {
      const { moduleId } = await createModule(account);
      const ids: string[] = [];
      for (let i = 1; i <= n; i++) {
        const { body } = await createLesson(
          moduleId,
          { title: `Leçon ${i}` },
          account,
        ).expect(201);
        ids.push(body.data.id);
      }
      return { moduleId, ids };
    }

    it('renumbers the lessons in the order sent', async () => {
      const { moduleId, ids } = await moduleWithLessons(teacherA, 3);
      const [a, b, c] = ids;

      const { body } = await reorder(moduleId, [c, a, b], teacherA).expect(200);

      expect(
        body.data.map((l: { id: string; position: number }) => [
          l.id,
          l.position,
        ]),
      ).toEqual([
        [c, 1],
        [a, 2],
        [b, 3],
      ]);
    });

    it('swaps two lessons despite the UNIQUE position constraint', async () => {
      const { moduleId, ids } = await moduleWithLessons(teacherA, 2);

      const { body } = await reorder(
        moduleId,
        [ids[1], ids[0]],
        teacherA,
      ).expect(200);

      expect(body.data.map((l: { id: string }) => l.id)).toEqual([
        ids[1],
        ids[0],
      ]);
    });

    it('answers 409 when the list is not the lessons of the module', async () => {
      const { moduleId, ids } = await moduleWithLessons(teacherA, 2);
      const other = await moduleWithLessons(teacherA, 1);

      const { body } = await reorder(moduleId, [ids[0]], teacherA).expect(409);
      expect(body).toEqual({
        status: 'fail',
        data: { message: 'La liste des leçons a changé. Rechargez la page.' },
      });
      await reorder(moduleId, [ids[0], other.ids[0]], teacherA).expect(409);
    });

    it('answers 400 for an empty list, a duplicate or an invalid id', async () => {
      const { moduleId, ids } = await moduleWithLessons(teacherA, 1);

      await reorder(moduleId, [], teacherA).expect(400);
      await reorder(moduleId, [ids[0], ids[0]], teacherA).expect(400);
      await reorder(moduleId, ['abc'], teacherA).expect(400);
    });

    it('lets an admin reorder, and answers 401, 403 and 404', async () => {
      const { moduleId, ids } = await moduleWithLessons(teacherA, 2);

      await reorder(moduleId, [...ids].reverse(), admin).expect(200);
      await reorder(moduleId, ids).expect(401);
      await reorder(moduleId, ids, student).expect(403);
      await reorder(moduleId, ids, teacherB).expect(403);
      await reorder(UNKNOWN_ID, [UNKNOWN_ID], teacherA).expect(404);
    });
  });
});
