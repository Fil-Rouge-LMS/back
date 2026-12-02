import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import {
  type Actor,
  CurrentActor,
} from '../../common/decorators/current-actor.decorator.js';
import { RequireRoles } from '../../common/decorators/require-roles.decorator.js';
import { parseUuid } from '../../common/pipes/parse-uuid.pipe.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import {
  createLessonSchema,
  type CreateLessonInput,
  reorderLessonsSchema,
  type ReorderLessonsInput,
  updateLessonSchema,
  type UpdateLessonInput,
} from './lesson.schemas.js';
import { LessonsService } from './lessons.service.js';

// Lessons of a module. The role is checked by @RequireRoles, the ownership of
// the course by LessonsService.
@Controller('catalogue')
@RequireRoles('ADMIN', 'TEACHER')
export class LessonsController {
  constructor(private readonly lessonsService: LessonsService) {}

  @Get('lessons/:lessonId')
  async getLesson(
    @CurrentActor() actor: Actor,
    @Param('lessonId', parseUuid('lessonId')) lessonId: string,
  ) {
    return {
      status: 'success',
      data: await this.lessonsService.getLesson(actor, lessonId),
    };
  }

  @Post('modules/:moduleId/lessons')
  async createLesson(
    @CurrentActor() actor: Actor,
    @Param('moduleId', parseUuid('moduleId')) moduleId: string,
    @Body(new ZodValidationPipe(createLessonSchema)) input: CreateLessonInput,
  ) {
    return {
      status: 'success',
      data: await this.lessonsService.createLesson(actor, moduleId, input),
    };
  }

  @Patch('lessons/:lessonId')
  async updateLesson(
    @CurrentActor() actor: Actor,
    @Param('lessonId', parseUuid('lessonId')) lessonId: string,
    @Body(new ZodValidationPipe(updateLessonSchema)) input: UpdateLessonInput,
  ) {
    return {
      status: 'success',
      data: await this.lessonsService.updateLesson(actor, lessonId, input),
    };
  }

  @Delete('lessons/:lessonId')
  @HttpCode(200)
  async deleteLesson(
    @CurrentActor() actor: Actor,
    @Param('lessonId', parseUuid('lessonId')) lessonId: string,
  ) {
    await this.lessonsService.deleteLesson(actor, lessonId);
    return { status: 'success', data: null };
  }

  @Put('modules/:moduleId/lessons/order')
  async reorderLessons(
    @CurrentActor() actor: Actor,
    @Param('moduleId', parseUuid('moduleId')) moduleId: string,
    @Body(new ZodValidationPipe(reorderLessonsSchema))
    input: ReorderLessonsInput,
  ) {
    return {
      status: 'success',
      data: await this.lessonsService.reorderLessons(actor, moduleId, input),
    };
  }
}
