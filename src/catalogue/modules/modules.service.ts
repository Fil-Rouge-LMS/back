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
import type {
  CreateModuleInput,
  ReorderModulesInput,
  UpdateModuleInput,
} from './module.schemas.js';
import { type ModuleCourse, ModulesRepository } from './modules.repository.js';

// PostgreSQL error code of a UNIQUE constraint violation. Drizzle wraps the
// driver error: the code is on the error itself or on its cause.
const UNIQUE_VIOLATION = '23505';

function moduleNotFound() {
  return new NotFoundException({
    status: 'fail',
    data: { message: 'Module introuvable.' },
  });
}

function notYourCourse() {
  return new ForbiddenException({
    status: 'fail',
    data: { message: 'Vous ne pouvez gérer que vos propres cours.' },
  });
}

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

  async updateModule(
    actor: Actor,
    moduleId: string,
    input: UpdateModuleInput,
  ): Promise<CourseModule> {
    await this.assertManagesModule(actor, moduleId);
    const updated = await this.modulesRepository.updateModule(moduleId, {
      title: input.title,
    });
    // deleted between the check and the update
    if (!updated) throw moduleNotFound();
    return updated;
  }

  // The front sends the list it shows: if a module was added or deleted
  // meanwhile, the list is out of date and the order is not applied.
  async reorderModules(
    actor: Actor,
    courseId: string,
    input: ReorderModulesInput,
  ): Promise<CourseModule[]> {
    await this.assertManagesCourse(actor, courseId);
    const result = await this.modulesRepository.reorderModules(
      courseId,
      input.moduleIds,
    );
    if (result === 'list-changed') {
      throw new ConflictException({
        status: 'fail',
        data: { message: 'La liste des modules a changé. Rechargez la page.' },
      });
    }
    return result;
  }

  // Positions are not renumbered: a gap is left (1, 3), the order stays right
  // and the reorder route renumbers everything.
  async deleteModule(actor: Actor, moduleId: string): Promise<void> {
    const { courseId } = await this.assertManagesModule(actor, moduleId);
    const result = await this.modulesRepository.deleteModule(
      moduleId,
      courseId,
    );
    if (result === 'not-found') throw moduleNotFound();
    if (result === 'last-module') {
      throw new ConflictException({
        status: 'fail',
        data: { message: 'Un cours publié doit garder au moins un module.' },
      });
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
    if (!canManageCourse(actor, found)) throw notYourCourse();
  }

  // A module is managed by the managers of its course. 404 when the module
  // does not exist or its course was deleted, then 403.
  private async assertManagesModule(
    actor: Actor,
    moduleId: string,
  ): Promise<ModuleCourse> {
    const found = await this.modulesRepository.findModuleCourse(moduleId);
    if (!found) throw moduleNotFound();
    if (!canManageCourse(actor, found)) throw notYourCourse();
    return found;
  }
}
