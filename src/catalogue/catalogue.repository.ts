import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import type { Database } from '../db/db.module.js';
import { DRIZZLE } from '../db/db.module.js';
import {
  type Course,
  course,
  courseModule,
  lesson,
  type NewCourse,
} from '../db/schema/index.js';
import type { CatalogueQuery } from './course.schemas.js';

// Columns returned by the API: deletedAt stays internal.
const courseColumns = {
  id: course.id,
  title: course.title,
  description: course.description,
  theme: course.theme,
  level: course.level,
  status: course.status,
  visibility: course.visibility,
  createdAt: course.createdAt,
  creatorId: course.creatorId,
  coverImageId: course.coverImageId,
};

export type CourseView = Omit<Course, 'deletedAt'>;

type CourseChanges = Partial<
  Pick<NewCourse, 'title' | 'description' | 'theme' | 'level' | 'visibility'>
>;

// Every query ignores soft-deleted courses.
const isActive = isNull(course.deletedAt);

// Shown in the public catalogue: published, public and not deleted.
const isListed = and(
  eq(course.status, 'PUBLISHED'),
  eq(course.visibility, 'PUBLIC'),
  isActive,
);

export type CatalogueItem = Pick<
  Course,
  | 'id'
  | 'title'
  | 'description'
  | 'theme'
  | 'level'
  | 'coverImageId'
  | 'createdAt'
> & { moduleCount: number; lessonCount: number; totalMinutes: number };

export type CatalogueFacets = {
  theme: Partial<Record<Course['theme'], number>>;
  level: Partial<Record<Course['level'], number>>;
};

// A search term is matched literally: %, _ and \ lose their LIKE meaning.
function containsPattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

// Conditions of the catalogue. `ignore` leaves one filter out, to count the
// options of that filter (each option shows how many courses it would give).
function catalogueConditions(
  { theme, level, q }: Pick<CatalogueQuery, 'theme' | 'level' | 'q'>,
  ignore?: 'theme' | 'level',
) {
  const pattern = q ? containsPattern(q) : undefined;
  return and(
    isListed,
    theme && ignore !== 'theme' ? eq(course.theme, theme) : undefined,
    level && ignore !== 'level' ? eq(course.level, level) : undefined,
    pattern
      ? or(ilike(course.title, pattern), ilike(course.description, pattern))
      : undefined,
  );
}

@Injectable()
export class CatalogueRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async insertCourse(values: NewCourse): Promise<CourseView> {
    const [created] = await this.db
      .insert(course)
      .values(values)
      .returning(courseColumns);
    return created;
  }

  async findActiveCourseById(id: string): Promise<CourseView | undefined> {
    const [found] = await this.db
      .select(courseColumns)
      .from(course)
      .where(and(eq(course.id, id), isActive));
    return found;
  }

  findActiveCoursesByCreator(creatorId: string): Promise<CourseView[]> {
    return this.db
      .select(courseColumns)
      .from(course)
      .where(and(eq(course.creatorId, creatorId), isActive))
      .orderBy(desc(course.createdAt));
  }

  findAllActiveCourses(): Promise<CourseView[]> {
    return this.db
      .select(courseColumns)
      .from(course)
      .where(isActive)
      .orderBy(desc(course.createdAt));
  }

  async updateCourse(
    id: string,
    changes: CourseChanges,
  ): Promise<CourseView | undefined> {
    const [updated] = await this.db
      .update(course)
      .set(changes)
      .where(and(eq(course.id, id), isActive))
      .returning(courseColumns);
    return updated;
  }

  // Returns false when the course was already deleted.
  async softDeleteCourse(id: string): Promise<boolean> {
    const deleted = await this.db
      .update(course)
      .set({ deletedAt: new Date() })
      .where(and(eq(course.id, id), isActive))
      .returning({ id: course.id });
    return deleted.length > 0;
  }

  // Public catalogue: one page of courses, the total and the option counts.
  async listCatalogue(query: CatalogueQuery): Promise<{
    items: CatalogueItem[];
    total: number;
    facets: CatalogueFacets;
  }> {
    const where = catalogueConditions(query);
    // Totals shown on each card, computed once per course: modules, lessons
    // and the sum of their estimates (a lesson without one counts for 0).
    const programStats = this.db
      .select({
        courseId: courseModule.courseId,
        moduleCount: sql<number>`count(distinct ${courseModule.id})::int`.as(
          'module_count',
        ),
        lessonCount: sql<number>`count(${lesson.id})::int`.as('lesson_count'),
        totalMinutes:
          sql<number>`coalesce(sum(${lesson.estimatedMinutes}), 0)::int`.as(
            'total_minutes',
          ),
      })
      .from(courseModule)
      .leftJoin(lesson, eq(lesson.moduleId, courseModule.id))
      .groupBy(courseModule.courseId)
      .as('program_stats');
    const [items, [{ total }], themeCounts, levelCounts] = await Promise.all([
      this.db
        .select({
          id: course.id,
          title: course.title,
          description: course.description,
          theme: course.theme,
          level: course.level,
          coverImageId: course.coverImageId,
          createdAt: course.createdAt,
          // a course without modules has no row in programStats
          moduleCount: sql<number>`coalesce(${programStats.moduleCount}, 0)`,
          lessonCount: sql<number>`coalesce(${programStats.lessonCount}, 0)`,
          totalMinutes: sql<number>`coalesce(${programStats.totalMinutes}, 0)`,
        })
        .from(course)
        .leftJoin(programStats, eq(programStats.courseId, course.id))
        .where(where)
        // id as a tie-breaker keeps the pages stable
        .orderBy(desc(course.createdAt), asc(course.id))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit),
      this.db.select({ total: count() }).from(course).where(where),
      this.db
        .select({ value: course.theme, total: count() })
        .from(course)
        .where(catalogueConditions(query, 'theme'))
        .groupBy(course.theme),
      this.db
        .select({ value: course.level, total: count() })
        .from(course)
        .where(catalogueConditions(query, 'level'))
        .groupBy(course.level),
    ]);
    return {
      items,
      total,
      facets: {
        theme: Object.fromEntries(themeCounts.map((r) => [r.value, r.total])),
        level: Object.fromEntries(levelCounts.map((r) => [r.value, r.total])),
      },
    };
  }

  // A course with its creator, its modules and the titles of its lessons,
  // both in position order.
  findCourseProgram(id: string) {
    return this.db.query.course.findFirst({
      where: and(eq(course.id, id), isActive),
      columns: { deletedAt: false },
      with: {
        creator: { columns: { id: true, name: true } },
        modules: {
          columns: {
            id: true,
            title: true,
            position: true,
            coverImageId: true,
          },
          orderBy: (table, { asc }) => [asc(table.position)],
          with: {
            lessons: {
              columns: {
                id: true,
                title: true,
                position: true,
                estimatedMinutes: true,
              },
              orderBy: (table, { asc }) => [asc(table.position)],
            },
          },
        },
      },
    });
  }
}
