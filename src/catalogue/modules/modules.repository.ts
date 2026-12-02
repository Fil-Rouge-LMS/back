import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '../../db/db.module.js';
import { DRIZZLE } from '../../db/db.module.js';
import {
  course,
  type CourseModule,
  courseModule,
} from '../../db/schema/index.js';

@Injectable()
export class ModulesRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  // The new module goes last: highest position of the course + 1, or 1 for
  // the first module. If two modules are added to the same course at the same
  // instant, both get the same position: UNIQUE (course_id, position) refuses
  // the second insert, and ModulesService answers 409.
  async insertModuleAtEnd(
    courseId: string,
    title: string,
  ): Promise<CourseModule> {
    const nextPosition = sql<number>`(
      select coalesce(max(${courseModule.position}), 0) + 1
      from ${courseModule}
      where ${eq(courseModule.courseId, courseId)}
    )`;
    const [created] = await this.db
      .insert(courseModule)
      .values({ courseId, title, position: nextPosition })
      .returning();
    return created;
  }

  // Creator of the course of a module, to check who may manage it.
  // undefined when the module does not exist or its course was deleted.
  async findModuleCourse(
    moduleId: string,
  ): Promise<{ creatorId: string } | undefined> {
    const [found] = await this.db
      .select({ creatorId: course.creatorId })
      .from(courseModule)
      .innerJoin(course, eq(courseModule.courseId, course.id))
      .where(and(eq(courseModule.id, moduleId), isNull(course.deletedAt)));
    return found;
  }

  // undefined when the module was deleted in the meantime.
  async updateModule(
    moduleId: string,
    changes: { title: string },
  ): Promise<CourseModule | undefined> {
    const [updated] = await this.db
      .update(courseModule)
      .set(changes)
      .where(eq(courseModule.id, moduleId))
      .returning();
    return updated;
  }
}
