import { Inject, Injectable } from '@nestjs/common';
import { and, count, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '../../db/db.module.js';
import { DRIZZLE } from '../../db/db.module.js';
import {
  type Course,
  course,
  type CourseModule,
  courseModule,
} from '../../db/schema/index.js';

export type ModuleCourse = Pick<Course, 'creatorId' | 'status'> & {
  courseId: string;
};

export type DeleteModuleResult = 'deleted' | 'not-found' | 'last-module';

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

  // Course of a module: its creator (who may manage it) and its status.
  // undefined when the module does not exist or its course was deleted.
  async findModuleCourse(moduleId: string): Promise<ModuleCourse | undefined> {
    const [found] = await this.db
      .select({
        courseId: course.id,
        creatorId: course.creatorId,
        status: course.status,
      })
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

  // Deletes the module, with its lessons, quizzes and the progress of the
  // students (ON DELETE CASCADE). A published course keeps at least one
  // module: its last one is not deleted ('last-module').
  // The course row is locked (FOR UPDATE) until the end of the transaction:
  // two deletions in the same course run one after the other, so they cannot
  // both count 2 modules and leave a published course empty.
  deleteModule(
    moduleId: string,
    courseId: string,
  ): Promise<DeleteModuleResult> {
    return this.db.transaction(async (tx) => {
      const [locked] = await tx
        .select({ status: course.status })
        .from(course)
        .where(eq(course.id, courseId))
        .for('update');
      if (!locked) return 'not-found';

      if (locked.status === 'PUBLISHED') {
        const [{ total }] = await tx
          .select({ total: count() })
          .from(courseModule)
          .where(eq(courseModule.courseId, courseId));
        if (total <= 1) return 'last-module';
      }

      const deleted = await tx
        .delete(courseModule)
        .where(
          and(
            eq(courseModule.id, moduleId),
            eq(courseModule.courseId, courseId),
          ),
        )
        .returning({ id: courseModule.id });
      return deleted.length > 0 ? 'deleted' : 'not-found';
    });
  }
}
