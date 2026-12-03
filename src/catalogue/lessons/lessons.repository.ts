import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  count,
  eq,
  inArray,
  isNull,
  notExists,
  notInArray,
  sql,
} from 'drizzle-orm';
import type { Database } from '../../db/db.module.js';
import { DRIZZLE } from '../../db/db.module.js';
import {
  course,
  courseModule,
  image,
  type Lesson,
  lesson,
  type NewLesson,
} from '../../db/schema/index.js';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

// A lesson with the course it belongs to: courseId for the front, creatorId
// to check who may manage it.
export type LessonWithCourse = Lesson & { courseId: string; creatorId: string };

export type DeleteLessonResult = 'deleted' | 'not-found' | 'last-lesson';

// 'list-changed': the list sent is not exactly the lessons of the module.
export type ReorderLessonsResult = Lesson[] | 'list-changed';

@Injectable()
export class LessonsRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  // undefined when the lesson does not exist or its course was deleted.
  async findLessonWithCourse(
    lessonId: string,
  ): Promise<LessonWithCourse | undefined> {
    const [found] = await this.db
      .select({
        id: lesson.id,
        title: lesson.title,
        content: lesson.content,
        estimatedMinutes: lesson.estimatedMinutes,
        position: lesson.position,
        moduleId: lesson.moduleId,
        courseId: course.id,
        creatorId: course.creatorId,
      })
      .from(lesson)
      .innerJoin(courseModule, eq(lesson.moduleId, courseModule.id))
      .innerJoin(course, eq(courseModule.courseId, course.id))
      .where(and(eq(lesson.id, lessonId), isNull(course.deletedAt)));
    return found;
  }

  // The new lesson goes last in its module (same rule as the modules: a
  // concurrent insert can get the same position, and UNIQUE refuses it).
  // Its images are attached in the same transaction.
  insertLessonAtEnd(
    values: Omit<NewLesson, 'id' | 'position'>,
    imageIds: string[],
  ): Promise<Lesson> {
    return this.db.transaction(async (tx) => {
      const nextPosition = sql<number>`(
        select coalesce(max(${lesson.position}), 0) + 1
        from ${lesson}
        where ${eq(lesson.moduleId, values.moduleId)}
      )`;
      const [created] = await tx
        .insert(lesson)
        .values({ ...values, position: nextPosition })
        .returning();
      await attachImages(tx, created.id, imageIds);
      return created;
    });
  }

  // imageIds is given when the content changes: the images of the lesson
  // are then synced with it, in the same transaction as the update.
  // undefined when the lesson was deleted in the meantime.
  updateLesson(
    lessonId: string,
    changes: Partial<Pick<NewLesson, 'title' | 'content' | 'estimatedMinutes'>>,
    imageIds?: string[],
  ): Promise<Lesson | undefined> {
    return this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(lesson)
        .set(changes)
        .where(eq(lesson.id, lessonId))
        .returning();
      if (updated && imageIds) {
        await detachRemovedImages(tx, lessonId, imageIds);
        await attachImages(tx, lessonId, imageIds);
      }
      return updated;
    });
  }

  // Deletes the lesson, with its quizzes, the progress of the students and
  // its image rows (ON DELETE CASCADE; the files go at the next cleanup).
  // In a published course, a module keeps at least one lesson.
  deleteLesson(
    lessonId: string,
    moduleId: string,
    courseId: string,
  ): Promise<DeleteLessonResult> {
    return this.db.transaction(async (tx) => {
      const locked = await lockCourse(tx, courseId);
      if (!locked) return 'not-found';

      if (locked.status === 'PUBLISHED') {
        const [{ total }] = await tx
          .select({ total: count() })
          .from(lesson)
          .where(eq(lesson.moduleId, moduleId));
        if (total <= 1) return 'last-lesson';
      }

      const deleted = await tx
        .delete(lesson)
        .where(and(eq(lesson.id, lessonId), eq(lesson.moduleId, moduleId)))
        .returning({ id: lesson.id });
      return deleted.length > 0 ? 'deleted' : 'not-found';
    });
  }

  // Gives the lessons positions 1, 2, 3... in the order of lessonIds, which
  // must be exactly the lessons of the module. Same two steps as for the
  // modules (negative positions first) because of UNIQUE (module_id, position).
  reorderLessons(
    courseId: string,
    moduleId: string,
    lessonIds: string[],
  ): Promise<ReorderLessonsResult> {
    return this.db.transaction(async (tx) => {
      await lockCourse(tx, courseId);

      const current = await tx
        .select({ id: lesson.id })
        .from(lesson)
        .where(eq(lesson.moduleId, moduleId));
      const currentIds = new Set(current.map((row) => row.id));
      if (
        lessonIds.length !== currentIds.size ||
        !lessonIds.every((id) => currentIds.has(id))
      ) {
        return 'list-changed';
      }

      await tx
        .update(lesson)
        .set({ position: sql`-${lesson.position}` })
        .where(eq(lesson.moduleId, moduleId));

      const finalPosition = sql.join(
        [
          sql`case ${lesson.id}`,
          ...lessonIds.map(
            (id, index) => sql`when ${id}::uuid then ${index + 1}::integer`,
          ),
          sql`end`,
        ],
        sql` `,
      );
      await tx
        .update(lesson)
        .set({ position: finalPosition })
        .where(eq(lesson.moduleId, moduleId));

      return tx
        .select()
        .from(lesson)
        .where(eq(lesson.moduleId, moduleId))
        .orderBy(asc(lesson.position));
    });
  }
}

// Locks the course row until the end of the transaction (FOR UPDATE). Every
// change of the structure of a course (deleting or reordering a module or a
// lesson) takes this lock first, so they run one after the other.
async function lockCourse(tx: Transaction, courseId: string) {
  const [locked] = await tx
    .select({ status: course.status })
    .from(course)
    .where(eq(course.id, courseId))
    .for('update');
  return locked;
}

// The images taken out of the content lose their lessonId: the hourly
// cleanup then deletes them like any unused image.
async function detachRemovedImages(
  tx: Transaction,
  lessonId: string,
  keptImageIds: string[],
): Promise<void> {
  await tx
    .update(image)
    .set({ lessonId: null })
    .where(
      and(
        eq(image.lessonId, lessonId),
        keptImageIds.length > 0
          ? notInArray(image.id, keptImageIds)
          : undefined,
      ),
    );
}

// The images of a lesson are uploaded before the lesson exists, so they are
// recorded without lessonId; the hourly cleanup would delete them. Setting
// lessonId keeps them. Only free images are attached: an image already in
// another lesson, or used as a course or module cover, is left alone (the
// lesson cascade would otherwise delete a cover). Unknown ids are ignored.
async function attachImages(
  tx: Transaction,
  lessonId: string,
  imageIds: string[],
): Promise<void> {
  if (imageIds.length === 0) return;
  await tx
    .update(image)
    .set({ lessonId })
    .where(
      and(
        inArray(image.id, imageIds),
        isNull(image.lessonId),
        notExists(
          tx
            .select({ id: course.id })
            .from(course)
            .where(eq(course.coverImageId, image.id)),
        ),
        notExists(
          tx
            .select({ id: courseModule.id })
            .from(courseModule)
            .where(eq(courseModule.coverImageId, image.id)),
        ),
      ),
    );
}
