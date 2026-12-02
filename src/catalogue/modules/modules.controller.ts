import { Body, Controller, Param, Post } from '@nestjs/common';
import {
  type Actor,
  CurrentActor,
} from '../../common/decorators/current-actor.decorator.js';
import { RequireRoles } from '../../common/decorators/require-roles.decorator.js';
import { parseUuid } from '../../common/pipes/parse-uuid.pipe.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import {
  createModuleSchema,
  type CreateModuleInput,
} from './module.schemas.js';
import { ModulesService } from './modules.service.js';

// Modules of a course. The role is checked by @RequireRoles, the ownership of
// the course by ModulesService.
@Controller('catalogue')
@RequireRoles('ADMIN', 'TEACHER')
export class ModulesController {
  constructor(private readonly modulesService: ModulesService) {}

  @Post('courses/:courseId/modules')
  async createModule(
    @CurrentActor() actor: Actor,
    @Param('courseId', parseUuid('courseId')) courseId: string,
    @Body(new ZodValidationPipe(createModuleSchema)) input: CreateModuleInput,
  ) {
    return {
      status: 'success',
      data: await this.modulesService.createModule(actor, courseId, input),
    };
  }
}
