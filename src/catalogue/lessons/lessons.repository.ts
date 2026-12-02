import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, notExists, sql } from 'drizzle-orm';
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

@Injectable()
export class LessonsRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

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
