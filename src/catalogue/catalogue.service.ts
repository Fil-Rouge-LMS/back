import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthRepository } from '../auth/auth.repository.js';
import type { SessionUser } from '../common/authenticated-request.js';
import type { Actor } from '../common/decorators/current-actor.decorator.js';
import {
  CatalogueRepository,
  type CourseView,
} from './catalogue.repository.js';
import { canManageCourse } from './course-access.js';
import type {
  CatalogueQuery,
  CreateCourseInput,
  ManagedCoursesQuery,
  UpdateCourseInput,
} from './course.schemas.js';

// At least 1, so that "page 1 of 1" is shown for an empty result.
function pageCount(total: number, limit: number): number {
  return Math.max(1, Math.ceil(total / limit));
}

function courseNotFound() {
  return new NotFoundException({
    status: 'fail',
    data: { message: 'Cours introuvable.' },
  });
}

@Injectable()
export class CatalogueService {
  constructor(
    private readonly catalogueRepository: CatalogueRepository,
    private readonly authRepository: AuthRepository,
  ) {}

  // Public catalogue: published and public courses only.
  async browseCatalogue(query: CatalogueQuery) {
    const { items, total, facets } =
      await this.catalogueRepository.listCatalogue(query);
    return {
      items,
      total,
      page: query.page,
      limit: query.limit,
      totalPages: pageCount(total, query.limit),
      facets,
    };
  }

  // Course page with its program. A published and public course is open to
  // everyone; any other course (draft, archived, private) only to its
  // managers. Everyone else gets 404, so that the course is not revealed.
  // Enrolled students read private courses through the progression module.
  async getCourseProgram(user: SessionUser | undefined, courseId: string) {
    const found = await this.catalogueRepository.findCourseProgram(courseId);
    if (!found) throw courseNotFound();

    const isListed =
      found.status === 'PUBLISHED' && found.visibility === 'PUBLIC';
    if (isListed || (user && (await this.canManage(user, found)))) {
      return found;
    }
    throw courseNotFound();
  }

  // The creator is always the caller, and a new course starts as a draft.
  createCourse(actor: Actor, input: CreateCourseInput): Promise<CourseView> {
    return this.catalogueRepository.insertCourse({
      ...input,
      creatorId: actor.id,
      status: 'DRAFT',
    });
  }

  // A teacher lists their own courses; an admin lists every course.
  async listManagedCourses(actor: Actor, query: ManagedCoursesQuery) {
    const creatorId = actor.roles.includes('ADMIN') ? undefined : actor.id;
    const { items, total, counts } =
      await this.catalogueRepository.listManagedCourses(query, creatorId);
    return {
      items,
      total,
      page: query.page,
      limit: query.limit,
      totalPages: pageCount(total, query.limit),
      counts,
    };
  }

  async updateCourse(
    actor: Actor,
    courseId: string,
    input: UpdateCourseInput,
  ): Promise<CourseView> {
    await this.loadManagedCourse(actor, courseId);
    const updated = await this.catalogueRepository.updateCourse(
      courseId,
      input,
    );
    // deleted between the check and the update
    if (!updated) throw courseNotFound();
    return updated;
  }

  // Soft delete: enrollments and progression are kept.
  async deleteCourse(actor: Actor, courseId: string): Promise<void> {
    await this.loadManagedCourse(actor, courseId);
    if (!(await this.catalogueRepository.softDeleteCourse(courseId))) {
      throw courseNotFound();
    }
  }

  // The roles are only read when the caller is not the creator.
  private async canManage(
    user: SessionUser,
    target: { creatorId: string },
  ): Promise<boolean> {
    if (target.creatorId === user.id) return true;
    const roles = await this.authRepository.findRoleLabels(user.id);
    return canManageCourse({ id: user.id, roles }, target);
  }

  // 404 when the course does not exist or was deleted, then 403 when the
  // caller does not manage it.
  private async loadManagedCourse(
    actor: Actor,
    courseId: string,
  ): Promise<CourseView> {
    const found = await this.catalogueRepository.findActiveCourseById(courseId);
    if (!found) throw courseNotFound();
    if (!canManageCourse(actor, found)) {
      throw new ForbiddenException({
        status: 'fail',
        data: { message: 'Vous ne pouvez gérer que vos propres cours.' },
      });
    }
    return found;
  }
}
