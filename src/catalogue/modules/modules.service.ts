import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Actor } from '../../common/decorators/current-actor.decorator.js';
import type { CourseModule } from '../../db/schema/index.js';
import { CatalogueRepository } from '../catalogue.repository.js';
import { canManageCourse } from '../course-access.js';
import type { CreateModuleInput } from './module.schemas.js';
import { ModulesRepository } from './modules.repository.js';

// PostgreSQL error code of a UNIQUE constraint violation. Drizzle wraps the
// driver error: the code is on the error itself or on its cause.
const UNIQUE_VIOLATION = '23505';

function isUniqueViolation(error: unknown): boolean {
  const { code, cause } = error as { code?: string; cause?: { code?: string } };
  return code === UNIQUE_VIOLATION || cause?.code === UNIQUE_VIOLATION;
}

@Injectable()
export class ModulesService {
  constructor(
    private readonly modulesRepository: ModulesRepository,
    private readonly catalogueRepository: CatalogueRepository,
  ) {}

  async createModule(
    actor: Actor,
    courseId: string,
    input: CreateModuleInput,
  ): Promise<CourseModule> {
    await this.assertManagesCourse(actor, courseId);
    try {
      return await this.modulesRepository.insertModuleAtEnd(
        courseId,
        input.title,
      );
    } catch (error) {
      // Two modules added to the same course at the same instant get the
      // same position: UNIQUE (course_id, position) refuses the second one.
      if (isUniqueViolation(error)) {
        throw new ConflictException({
          status: 'fail',
          data: {
            message:
              "Un autre module vient d'être ajouté à ce cours. Réessayez.",
          },
        });
      }
      throw error;
    }
  }

  // Same rule and same answers as the course routes: 404 when the course does
  // not exist or was deleted, then 403 when the caller does not manage it.
  // TODO: share with CatalogueService.loadManagedCourse once PR back#4 is
  // merged (left untouched here to avoid conflicts during its review).
  private async assertManagesCourse(
    actor: Actor,
    courseId: string,
  ): Promise<void> {
    const found = await this.catalogueRepository.findActiveCourseById(courseId);
    if (!found) {
      throw new NotFoundException({
        status: 'fail',
        data: { message: 'Cours introuvable.' },
      });
    }
    if (!canManageCourse(actor, found)) {
      throw new ForbiddenException({
        status: 'fail',
        data: { message: 'Vous ne pouvez gérer que vos propres cours.' },
      });
    }
  }
}
