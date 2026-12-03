import { ConflictException, Injectable } from '@nestjs/common';
import { isUniqueViolation } from '../../common/database-errors.js';
import type { Actor } from '../../common/decorators/current-actor.decorator.js';
import type { Lesson } from '../../db/schema/index.js';
import {
  lessonNotFound,
  moduleNotFound,
  notYourCourse,
} from '../catalogue-errors.js';
import { canManageCourse } from '../course-access.js';
import {
  type ModuleCourse,
  ModulesRepository,
} from '../modules/modules.repository.js';
import { collectImageIds } from './lesson-images.js';
import type {
  CreateLessonInput,
  ReorderLessonsInput,
  UpdateLessonInput,
} from './lesson.schemas.js';
import { LessonsRepository } from './lessons.repository.js';

// A lesson as the API returns it: with its courseId, without the creator.
export type LessonView = Lesson & { courseId: string };

@Injectable()
export class LessonsService {
  constructor(
    private readonly lessonsRepository: LessonsRepository,
    private readonly modulesRepository: ModulesRepository,
  ) {}

  // Preview or edition by a manager. Students read lessons through the
  // progression module, which checks their enrollment.
  async getLesson(actor: Actor, lessonId: string): Promise<LessonView> {
    const found = await this.lessonsRepository.findLessonWithCourse(lessonId);
    if (!found) throw lessonNotFound();
    if (!canManageCourse(actor, found)) throw notYourCourse();
    const { creatorId: _creatorId, ...lesson } = found;
    return lesson;
  }

  async updateLesson(
    actor: Actor,
    lessonId: string,
    input: UpdateLessonInput,
  ): Promise<LessonView> {
    const { courseId } = await this.getLesson(actor, lessonId);
    const updated = await this.lessonsRepository.updateLesson(
      lessonId,
      {
        title: input.title,
        content: input.content,
        estimatedMinutes: input.estimatedMinutes,
      },
      input.content ? collectImageIds(input.content) : undefined,
    );
    // deleted between the check and the update
    if (!updated) throw lessonNotFound();
    return { ...updated, courseId };
  }

  async reorderLessons(
    actor: Actor,
    moduleId: string,
    input: ReorderLessonsInput,
  ): Promise<Lesson[]> {
    const { courseId } = await this.assertManagesModule(actor, moduleId);
    const result = await this.lessonsRepository.reorderLessons(
      courseId,
      moduleId,
      input.lessonIds,
    );
    if (result === 'list-changed') {
      throw new ConflictException({
        status: 'fail',
        data: { message: 'La liste des leçons a changé. Rechargez la page.' },
      });
    }
    return result;
  }

  // Positions are not renumbered: a gap is left, as for the modules.
  async deleteLesson(actor: Actor, lessonId: string): Promise<void> {
    const { moduleId, courseId } = await this.getLesson(actor, lessonId);
    const result = await this.lessonsRepository.deleteLesson(
      lessonId,
      moduleId,
      courseId,
    );
    if (result === 'not-found') throw lessonNotFound();
    if (result === 'last-lesson') {
      throw new ConflictException({
        status: 'fail',
        data: {
          message:
            'Dans un cours publié, chaque module doit garder au moins une leçon.',
        },
      });
    }
  }

  async createLesson(
    actor: Actor,
    moduleId: string,
    input: CreateLessonInput,
  ): Promise<Lesson> {
    await this.assertManagesModule(actor, moduleId);
    try {
      return await this.lessonsRepository.insertLessonAtEnd(
        {
          moduleId,
          title: input.title,
          content: input.content,
          estimatedMinutes: input.estimatedMinutes ?? null,
        },
        collectImageIds(input.content),
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({
          status: 'fail',
          data: {
            message:
              "Une autre leçon vient d'être ajoutée à ce module. Réessayez.",
          },
        });
      }
      throw error;
    }
  }

  // A lesson is managed by the managers of the course of its module: 404
  // when the module does not exist or its course was deleted, then 403.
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
