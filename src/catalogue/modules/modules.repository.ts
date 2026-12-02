import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { Database } from '../../db/db.module.js';
import { DRIZZLE } from '../../db/db.module.js';
import { type CourseModule, courseModule } from '../../db/schema/index.js';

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
}
