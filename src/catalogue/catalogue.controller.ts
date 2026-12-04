import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type { SessionUser } from '../common/authenticated-request.js';
import {
  type Actor,
  CurrentActor,
} from '../common/decorators/current-actor.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { OptionalSession } from '../common/decorators/optional-session.decorator.js';
import { Public } from '../common/decorators/public.decorator.js';
import { RequireRoles } from '../common/decorators/require-roles.decorator.js';
import { parseUuid } from '../common/pipes/parse-uuid.pipe.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { CatalogueService } from './catalogue.service.js';
import {
  type CatalogueQuery,
  catalogueQuerySchema,
  createCourseSchema,
  type CreateCourseInput,
  type ManagedCoursesQuery,
  managedCoursesQuerySchema,
  updateCourseSchema,
  type UpdateCourseInput,
} from './course.schemas.js';

// Public catalogue and course management. Management routes are open to
// teachers on their own courses and to admins on every course: the role is
// checked by @RequireRoles, the ownership by CatalogueService.
@Controller('catalogue/courses')
export class CatalogueController {
  constructor(private readonly catalogueService: CatalogueService) {}

  @Get()
  @Public()
  async browseCatalogue(
    @Query(new ZodValidationPipe(catalogueQuerySchema)) query: CatalogueQuery,
  ) {
    return {
      status: 'success',
      data: await this.catalogueService.browseCatalogue(query),
    };
  }

  @Post()
  @RequireRoles('ADMIN', 'TEACHER')
  async createCourse(
    @CurrentActor() actor: Actor,
    @Body(new ZodValidationPipe(createCourseSchema)) input: CreateCourseInput,
  ) {
    return {
      status: 'success',
      data: await this.catalogueService.createCourse(actor, input),
    };
  }

  // Declared before ':courseId', otherwise "mine" would be read as an id.
  @Get('mine')
  @RequireRoles('ADMIN', 'TEACHER')
  async listMyCourses(
    @CurrentActor() actor: Actor,
    @Query(new ZodValidationPipe(managedCoursesQuerySchema))
    query: ManagedCoursesQuery,
  ) {
    return {
      status: 'success',
      data: await this.catalogueService.listManagedCourses(actor, query),
    };
  }

  // Public for a published and public course; its managers also see it while
  // it is a draft, archived or private.
  @Get(':courseId')
  @OptionalSession()
  async getCourse(
    @CurrentUser() user: SessionUser | undefined,
    @Param('courseId', parseUuid('courseId')) courseId: string,
  ) {
    return {
      status: 'success',
      data: await this.catalogueService.getCourseProgram(user, courseId),
    };
  }

  @Patch(':courseId')
  @RequireRoles('ADMIN', 'TEACHER')
  async updateCourse(
    @CurrentActor() actor: Actor,
    @Param('courseId', parseUuid('courseId')) courseId: string,
    @Body(new ZodValidationPipe(updateCourseSchema)) input: UpdateCourseInput,
  ) {
    return {
      status: 'success',
      data: await this.catalogueService.updateCourse(actor, courseId, input),
    };
  }

  @Delete(':courseId')
  @RequireRoles('ADMIN', 'TEACHER')
  @HttpCode(200)
  async deleteCourse(
    @CurrentActor() actor: Actor,
    @Param('courseId', parseUuid('courseId')) courseId: string,
  ) {
    await this.catalogueService.deleteCourse(actor, courseId);
    return { status: 'success', data: null };
  }
}
