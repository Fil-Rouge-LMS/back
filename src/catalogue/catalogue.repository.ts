import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  isNull,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { Database } from '../db/db.module.js';
import { DRIZZLE } from '../db/db.module.js';
import {
  type Course,
  course,
  courseModule,
  lesson,
  type NewCourse,
} from '../db/schema/index.js';
import type { CatalogueQuery, ManagedCoursesQuery } from './course.schemas.js';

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

export type ManagedCourseItem = CourseView & {
  moduleCount: number;
  lessonCount: number;
};

// Number of courses per tab of the managers' list.
export type ManagedCourseCounts = {
  all: number;
  published: number;
  draft: number;
};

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

  // Totals of each course, computed once per course: modules, lessons and the
  // sum of their estimates (a lesson without one counts for 0). A course
  // without modules has no row: read the columns with coalesce.
  private programStats() {
    return this.db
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
  }

  // Courses of their managers: one page, the total of the current tab and the
  // number of courses per tab. Without creatorId (admin), every course is
  // listed. Archived courses are never listed.
  async listManagedCourses(
    query: ManagedCoursesQuery,
    creatorId?: string,
  ): Promise<{
    items: ManagedCourseItem[];
    total: number;
    counts: ManagedCourseCounts;
  }> {
    const managed = and(
      isActive,
      ne(course.status, 'ARCHIVED'),
      creatorId ? eq(course.creatorId, creatorId) : undefined,
    );
    const where = and(
      managed,
      query.status ? eq(course.status, query.status) : undefined,
    );
    const programStats = this.programStats();
    const [items, [{ total }], statusCounts] = await Promise.all([
      this.db
        .select({
          ...courseColumns,
          moduleCount: sql<number>`coalesce(${programStats.moduleCount}, 0)`,
          lessonCount: sql<number>`coalesce(${programStats.lessonCount}, 0)`,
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
        .select({ status: course.status, total: count() })
        .from(course)
        .where(managed)
        .groupBy(course.status),
    ]);
    const countOf = (status: Course['status']) =>
      statusCounts.find((row) => row.status === status)?.total ?? 0;
    const published = countOf('PUBLISHED');
    const draft = countOf('DRAFT');
    return {
      items,
      total,
      counts: { all: published + draft, published, draft },
    };
  }

  // Public catalogue: one page of courses, the total and the option counts.
  async listCatalogue(query: CatalogueQuery): Promise<{
    items: CatalogueItem[];
    total: number;
    facets: CatalogueFacets;
  }> {
    const where = catalogueConditions(query);
    const programStats = this.programStats();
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
