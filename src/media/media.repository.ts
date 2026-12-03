import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, lt, notExists } from 'drizzle-orm';
import type { Database } from '../db/db.module.js';
import { DRIZZLE } from '../db/db.module.js';
import {
  course,
  courseModule,
  type Image,
  image,
  lesson,
  type NewImage,
} from '../db/schema/index.js';

// Database access of the media module: the table `image`, and reading the
// course of a lesson to check who may attach an image to it.
@Injectable()
export class MediaRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  // lesson -> module -> course. undefined if the lesson does not exist.
  async findLessonCourse(
    lessonId: string,
  ): Promise<{ creatorId: string } | undefined> {
    const [row] = await this.db
      .select({ creatorId: course.creatorId })
      .from(lesson)
      .innerJoin(courseModule, eq(lesson.moduleId, courseModule.id))
      .innerJoin(course, eq(courseModule.courseId, course.id))
      .where(eq(lesson.id, lessonId));
    return row;
  }

  // undefined if no image has this id.
  async findImageKey(id: string): Promise<string | undefined> {
    const [row] = await this.db
      .select({ storageKey: image.storageKey })
      .from(image)
      .where(eq(image.id, id));
    return row?.storageKey;
  }

  // undefined if an image already uses this storage key (unique column).
  async insertImage(values: NewImage): Promise<Image | undefined> {
    const [row] = await this.db
      .insert(image)
      .values(values)
      .onConflictDoNothing({ target: image.storageKey })
      .returning();
    return row;
  }

  // Cleanup, step 1. An orphan row: no lesson, used as cover by no course
  // and no module, and older than the given date (an image just uploaded
  // may not be used yet). Returns the number of deleted rows.
  async deleteOrphanImages(uploadedBefore: Date): Promise<number> {
    const deleted = await this.db
      .delete(image)
      .where(
        and(
          isNull(image.lessonId),
          lt(image.uploadedAt, uploadedBefore),
          notExists(
            this.db
              .select({ id: course.id })
              .from(course)
              .where(eq(course.coverImageId, image.id)),
          ),
          notExists(
            this.db
              .select({ id: courseModule.id })
              .from(courseModule)
              .where(eq(courseModule.coverImageId, image.id)),
          ),
        ),
      )
      .returning({ id: image.id });
    return deleted.length;
  }

  // Cleanup, step 2: every key still referenced by a row.
  async findAllStorageKeys(): Promise<Set<string>> {
    const rows = await this.db
      .select({ storageKey: image.storageKey })
      .from(image);
    return new Set(rows.map((row) => row.storageKey));
  }
}
