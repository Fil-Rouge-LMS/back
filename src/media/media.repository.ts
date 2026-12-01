import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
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
}
